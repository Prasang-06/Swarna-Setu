# AURIVON — Premium Customer Visual Commerce Redesign Report

**Date:** 2026-12-08  
**Reference Inspiration:** Tanishq luxury Indian jewellery UX hierarchy (adapted strictly to AURIVON's multi-vendor marketplace identity — zero copied logos, brand assets, layouts, or third-party photographs)  
**Brand Palette Preserved:** Ivory `#FAF8F5`, Champagne Gold `#B38738` (`#7A581C` dark accent), Burgundy `#722631`, Deep Charcoal `#1C1917`, Warm Grey `#70695E`, Surfaces `#FFFFFF` / `#F5F0E6`

---

## 1. Phase 1 Audit Summary (Pre-Redesign Gaps Identified)

Before editing code, the existing storefront was audited across all customer routes, navigation, cards, media helpers, and merchandising settings:
1. **External Image Dependency Deficit:** [lib/seo/curated-collections.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/seo/curated-collections.ts), [lib/catalogue/formatters.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/catalogue/formatters.ts), and [marketplace-home-view.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/marketplace-home-view.tsx) relied on hotlinked external Unsplash URLs, with zero bespoke editorial photography in `public/`.
2. **Hero & Merchandising Configuration:** The homepage hero was a static 2-column framed box with hardcoded copy and zero slide/mobile crop separation, while `homepage.merchandising` (`platform_settings`) only stored section booleans and collection slug order.
3. **Mobile Header Search Discoverability:** Search on viewports `<= 820px` was hidden behind a top icon toggle instead of being immediately accessible to mobile shoppers.
4. **Typography Variable Wiring:** `app/layout.tsx` exported `--font-cormorant`, `--font-cinzel`, and `--font-plus-jakarta`, whereas [globals.css](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/globals.css) referenced raw font family strings rather than Next Font CSS variables.
5. **Visual Section Density:** Category tiles (`94px` height), Material tiles (text-only), Collection rail (reused tiny category boxes), and absent Occasion / Editorial Campaign sections lacked image-led luxury storytelling.

---

## 2. Architecture & Visual Changes Implemented

### A. Typography & Design Tokens ([app/globals.css](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/globals.css))
- Wired Next Font CSS variables (`var(--font-cormorant)`, `var(--font-cinzel)`, `var(--font-plus-jakarta)`) into `--font-serif`, `--font-display`, and `--font-sans`.
- Preserved light/dark themes (`[data-theme="dark"]`) and restrained ivory/gold/burgundy tokens without glassmorphism clutter or neon accents.

### B. Admin-Editable Merchandising & Campaign Configuration
- Extended `HomepageSectionConfig` ([lib/discovery/types.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/discovery/types.ts)) and `normalizeHomepageSectionConfig()` ([lib/discovery/merchandising-config.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/discovery/merchandising-config.ts)) cleanly with backwards-compatible defaults:
  - `announcementEnabled` & `announcementItems` (`text`, safe `/...` `href`)
  - `heroSlides` (separate `desktopImageUrl` and `mobileImageUrl` crops, `eyebrow`, `heading`, `subheading`, `ctaLabel`, `ctaHref`, optional secondary CTA)
  - `editorialCampaigns` (*Thoughtful Gifts*, *Everyday Elegance*, *Crafted for Special Moments*)
  - `showOccasionsSection`, `showCampaignsSection`, `showAssuranceSection`
- All URL fields enforce `sanitizePublicMediaUrl()` and safe local route validation.
- Added in-modal schema guidance inside Admin Policy Editor ([admin-content-settings-audit-panels.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/admin/components/admin-content-settings-audit-panels.tsx)).
- Added `getPublicAnnouncementConfigAction()` in [actions/discovery.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/actions/discovery.ts) and prioritized primary jewellery categories (`earrings`, `rings`, `necklaces`, `pendants`, `bangles`, `bracelets`, `chains`, `mangalsutras`, `nose-jewellery`, `anklets`, `bridal-sets`, `silver-jewellery`).

### C. Header, Announcement Strip & Mobile Search ([components/site-header.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/site-header.tsx))
- Hydrates configurable announcements from `homepage.merchandising` with clickable destinations.
- Added `.mobile-quick-search-bar` directly below the compact mobile header bar (`<= 820px`) so mobile visitors immediately see `"Search rings, necklaces, earrings, jewellers and more..."` with instant server-backed dropdown suggestions and recent searches, while freeing top header chrome (`Logo`, `Bag`, `Account`, `Hamburger`).

### D. Complete 12-Section Homepage Architecture ([components/marketplace-home-view.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/marketplace-home-view.tsx) & [app/page.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/page.tsx))
1. **Announcement Bar** (Admin-configurable campaign/store highlights).
2. **Premium Responsive Hero Campaign Banner** (2 slides with interactive controls + pause on hover/focus, dedicated desktop 16:9 widescreen crops & mobile 3:4 portrait crops, high-contrast directional dark scrim, honest verified-showroom summary never showing `"0 Verified Showrooms"`).
3. **Trust Bar** + **Admin Reference Bullion Ticker** (renders live rates strictly when configured).
4. **Shop by Category** (12 symmetric square photography tiles via `<JewelleryImage />` — shows live counts only when `> 0`).
5. **Shop by Material** (image-enhanced cards for Gold, Diamonds, 925 Silver, Artificial & Fashion, Gemstones & Polki, Platinum).
6. **Shop by Budget** (`Under ₹5,000` through `Above ₹1,00,000`).
7. **Discover Collections** (`.collection-editorial-grid` — 8 editorial story cards with `aspect-ratio: 4/4.8`, subtle hover zoom, working `/collections/[slug]` routes, preserved cleanly even on DB cold fallback via [app/page.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/page.tsx)).
8. **Trending Jewellery**, **New Arrivals**, **Daily Wear**, **Wedding & Occasion**, **Under ₹50K**, and **Recently Viewed Recommendations** (strictly data-driven from active DB records and auto-hidden when empty).
9. **Shop by Occasion** (6 portrait editorial tiles via `OCCASION_DISCOVERY_TILES` in [lib/discovery/navigation.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/discovery/navigation.ts): *Wedding*, *Engagement*, *Anniversary*, *Everyday*, *Festive*, *Gifting*).
10. **Featured Jewellers / Independent Showrooms** (verified/approved only, capped to 6 featured cards on home with accurate `"View All"` link, `<JewelleryImage />` showroom covers & logos).
11. **Gifting & Editorial Campaigns** (configurable 3-card showcase) + **Custom Jewellery Studio**.
12. **Trust & Shopping Assurance** (honest claims matching actual platform policies: *Verified Jewellers*, *Transparent Information*, *Shop & Collect*, *Shop & Deliver where configured*) + **Jeweller Onboarding Callout** + **Complete [SiteFooter](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/site-footer.tsx)**.

### E. Premium Product Cards ([components/product-card.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/product-card.tsx))
- Refined ivory/white gallery stage, subtle purity pill, wishlist & compare controls, clean jeweller link, restrained policy pills (`Direct Buy`, `Delivery`, `Customisable`), accurate pricing & availability, and responsive Direct Buy (`Add` + `Buy Now` + optional `Request Quotation`) vs Quotation Required actions driven strictly by `resolveProductPurchasePolicy(product)` (never inferred from material).

---

## 3. Preserved Functionality & Verification Scope

All security and marketplace workflows remain untouched: Customer/Seller/Admin portal separation, RLS & auth guards, wishlist/cart persistence, Shop & Collect passcodes, Shop & Deliver rules, analytics tracking, and admin moderation.

**Post-Final-Edit Build & Test Verification:**
- `npx tsc --noEmit`: **Passed (`exit code 0`)**.
- `npm run lint`: **Passed (`exit code 0`)**.
- `npx next build --webpack`: **Passed (`exit code 0`, 25/25 static pages generated)**.
- Unit/UX/SEO/Portal Vitest suites (8 files): **8 passed (8), 109 passed (109)** — `tests/discovery/discovery-unit.test.ts`, `tests/discovery/customer-ux-redesign.test.ts`, `tests/seo/seo-unit.test.ts`, `tests/security/three-portal-separation.test.ts`, `tests/security/pre-launch-readiness.test.ts`, `tests/catalogue/validation.test.ts`, `tests/foundation/sanity.test.ts`, `tests/auth/session.test.ts`.
- **Verification Limitation:** During this redesign verification run, local Docker Postgres (`127.0.0.1:54322`) was stopped on the host (`com.docker.service` inactive), so DB-dependent E2E suites (`discovery-e2e.test.ts`, `module12-analytics.test.ts`, live-DB scenarios in `direct-buy.test.ts`, `seo-routes-e2e.test.ts`) and live seeded `/product/[id]` PDP rendering could not reach Postgres and require starting Docker Desktop / `supabase` locally (or testing in staging) to complete live-DB product card & PDP browser checks.
