# AURIVON — Mobile-First Responsive Redesign & App-Like Experience Report

**Date:** 2026-12-04  
**Scope:** Existing AURIVON Next.js marketplace storefront, Customer Portal, Seller Portal, and Admin Console (`04-development/Swarna-Setu`)  
**Repository Rules Respected:** No database reset, no mock/fake product data, no backend/RBAC/order/payment regressions, no commits, pushes, merges, or deployments performed.

---

## 1. Problems Discovered (Visual Screenshots & Live Audit)

Baseline headless Chrome captures (`before-home-375.png`, `before-home-320-320.png`, `before-hero-clean-375.png`, `before-cards-375.png`, `before-custom-375.png`, `before-search-375.png`, `before-pdp-375.png`, `before-footer-375.png`) and DOM measurements across `320px`–`1440px` uncovered the following issues:

1. **Severe Mobile Header Horizontal Overflow (`scrollWidth = 527px`)**
   - On every public route at `320px`, `360px`, `375px`, `390px`, `414px`, and `430px`, `.header-actions` crowded 6–8 unwrapped controls (`Bag`, `Saved`, `Compare`, `Enquiries`, `Sign In`, `ThemeToggle`, `Hamburger`) onto a single row, forcing `Sign In`, `ThemeToggle`, and the `Hamburger` menu completely past the right viewport edge (`overflowPx: +207px` at `320px`, `+152px` at `375px`, `+97px` at `430px`).
2. **Oversized Wrapped Announcement Bar (`88px` tall on mobile)**
   - `.announcement-strip` wrapped three trust badges onto three stacked lines on screens `<= 430px`, eating `88px` above the header (combined top chrome reached `204px` including the secondary category strip).
3. **Hidden Editorial Copy & Customer Protection Disclaimers**
   - Prior responsive overrides (`app/globals.css`) hid `.hero-lead`, `.hero-proof-strip`, `.section-header-copy p`, `.footer-trust-grid`, `.footer-disclaimer`, and `.footer-tagline` with `display: none`.
   - Meanwhile, the oversized `.cookie-banner` stacked large full-width action buttons over ~65% of initial mobile hero screens.
4. **Missing Skeleton Styles & Broken External Photography**
   - Route `loading.tsx` boundaries (`app/search/loading.tsx`, `app/category/[slug]/loading.tsx`, `app/product/[id]/loading.tsx`, `app/shops/[slug]/loading.tsx`) used `.skeleton-block`, `.skeleton-line`, `.skeleton-line--short`, `.skeleton-line--wide`, and `.skeleton-line--title` classes that had **no CSS rules** in `app/globals.css`, leaving blank unstyled boxes during Suspense loading.
   - `lib/seo/curated-collections.ts` (Mangalsutras) and live DB seed entries referenced a retired Unsplash photo (`https://images.unsplash.com/photo-1611591475871-34a946dfbfa2`), yielding `naturalWidth === 0` (`1–2` broken images on `/` across `360px`–`1440px`) and blank beige card image frames.
   - `JewelleryImage` did not synchronize `imgSrc` when `src` changed across client navigation/filtering.
5. **1-Column Oversized Mobile Product Cards (`<= 390px`)**
   - `.products-grid` dropped to 1 column at `<= 390px`, creating ~600px vertical cards with clipped bottom button groups.
6. **Product Detail & Footer Overflow at `320px`–`375px`**
   - `.product-detail-hero` used `grid-template-columns: 1fr` (without `minmax(0, 1fr)`), allowing child containers on `/product/[id]` to expand to `402px` (`+27px` overflow at `375px`).
   - `.footer-legal-links` lacked `flex-wrap: wrap`, causing horizontal overflow at `320px` (`+6px` to `+75px`).

---

## 2. Root Causes & Fixes Implemented

### Files Modified / Added

| File | Purpose of Change |
| :--- | :--- |
| [app/layout.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/layout.tsx) | Added `viewportFit: "cover"` to `viewport` metadata export for notched devices and mounted `<MobileBottomNav />`. |
| [components/mobile-bottom-nav.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/mobile-bottom-nav.tsx) *(new)* | Added fixed 5-destination mobile bottom navigation (`Home`, `Categories`, `Wishlist`, `Orders`, `Account`) synced with live session portal routing and saved wishlist badge count; omitted on `/admin`, `/seller`, `/checkout`, and `/auth` routes. |
| [components/site-header.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/site-header.tsx) | Split `.announcement-desktop` and rotating single-line `.announcement-mobile` ticker; streamlined mobile top bar to 4 priority controls (`Search`, `Bag`, `Account`, `Menu`); added slide-down `.mobile-search-panel` reusing live suggestion dropdown; added Compare, Custom Studio, and ThemeToggle cleanly inside `.mobile-menu-drawer`; upgraded suggestion thumbnail `<img>` to `<JewelleryImage>`. |
| [components/product-card.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/product-card.tsx) | Replaced hardcoded inline `right: 46` compare toggle positioning with `.product-compare-btn` and structured `.product-card-foot` buttons with `.product-card-actions` / `.product-quote-btn` for collision-free 2-column mobile cards. |
| [components/marketplace-home-view.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/marketplace-home-view.tsx) | Upgraded Custom Studio banner `<img>` to `<JewelleryImage fill priority />` with fallback handling. |
| [components/ui/jewellery-image.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/ui/jewellery-image.tsx) | Added `useEffect` sync on `src` changes and `normalizeJewellerySrc` mapping to replace retired Unsplash URL `photo-1611591475871-34a946dfbfa2` cleanly without resetting database records. |
| [components/ui/error-state.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/ui/error-state.tsx) | Replaced rose-tinted utility classes with theme-aware `.aurivon-error-state` tokens supporting both Light Ivory and Charcoal Dark themes. |
| [lib/seo/curated-collections.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/seo/curated-collections.ts) | Updated `mangalsutras.heroImg` from retired Unsplash URL to verified working gold craftsmanship URL. |
| [app/globals.css](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/globals.css) | Restored customer copy and footer disclaimers; added `.skeleton-block` / `.skeleton-line*` shimmer animations; added safe-area insets; added mobile header/bottom-nav layout, hero CTAs, 2-column mobile card grid (`341px`–`580px`), horizontal swipe category rail, sheet modals, PDP `minmax(0, 1fr)` containment, `.footer-legal-links` wrapping, compact `.cookie-banner`, and `.table-wrap` portal scrolling. |

---

## 3. Mobile Navigation & Header Changes

- **Announcement Strip:** Reduced from `88px` (3 stacked lines) to `31px` single-line auto-rotating banner (`Verified Nagpur Jewellery Showrooms` / `Direct Buy & Showroom Quotations` / `Verified Inspection & Secure Delivery`) + `Nagpur` location pin on `<= 820px`. Desktop (`> 820px`) continues displaying all three inline at `33px`.
- **Top Header Bar (`<= 820px`):** `58px–59px` height with `padding-top: env(safe-area-inset-top)`. Shows brand identity + **Search** toggle (opens inline slide-down `.mobile-search-panel` with live search results), **Shopping Bag** with badge count, **Account** shortcut (`accountHref` or `/login`), and **Hamburger Menu** (contains categories, portal switcher, `Compare`, `Saved Drawer`, `Custom Studio`, and `ThemeToggle`). Redundant top `.header-categories-nav` is hidden on `<= 820px` since categories live in Bottom Nav and horizontal mobile browse strip.
- **Fixed Mobile Bottom Nav (`.mobile-bottom-nav`):** `5` tabs (`Home` -> `/`, `Categories` -> `/category/all`, `Wishlist` -> `/customer/wishlist`, `Orders` -> `/customer/orders`, `Account` -> session-aware route) with active highlight pill, saved item count badge, `env(safe-area-inset-bottom)` clearance, and `body:has(.mobile-bottom-nav)` spacing so `.site-footer`, `.cookie-banner`, and `.pdp-sticky-bar` never overlap navigation.

---

## 4. Responsive Behavior by Page & All Three Portals

- **Homepage (`/`):** Compact hero (`h1`, readable `.hero-lead`, primary `Explore Collection` spanning full row over 2-col `Meet Our Jewellers` + `Custom Studio`, concise proof strip, crisp `220px` framed jewellery portrait + live showroom counter); horizontal scroll-snap category rail; 2-column mobile jewellery grid (`341px`–`580px`, stacking to 1 column cleanly at `<= 340px`) with `1:1` photography, bottom-left purity tags, top-right Compare & Save icons, and stacked card CTAs; stacked dark Custom Studio banner with eager/priority photo on top; restored customer trust bar & legal footer with safe-area padding.
- **Search & Category (`/search`, `/category/[slug]`):** Collapsible `Filters` drawer (`facet-mobile-toggle` + `.facet-sidebar.is-mobile-open`), full-width sort selector, responsive 2-col product cards, `ErrorState` with retry on failure.
- **Product Detail (`/product/[id]`):** Constrained `grid-template-columns: minmax(0, 1fr)` gallery & info column (`0px` overflow at `320px`, `375px`, `430px`), bottom-sheet modal dialogs (`border-radius: 16px`, `max-height: calc(100dvh - 20px)`).
- **Custom Studio (`/custom-request`), Compare (`/compare`), Login (`/login`):** Responsive `.form-grid` (`1fr` on mobile), `16px` mobile inputs preventing iOS zoom, wrapped `.footer-legal-links`.
- **Authenticated Three-Portal Verification (`Customer`, `Seller`, `Admin`):**
  - Verified live authenticated sessions for `/customer/account`, `/seller/dashboard`, and `/admin/dashboard` across `320px`, `375px`, `430px`, `768px`, and `1280px`. All tested viewports reported `0px` horizontal overflow (`scrollW === innerWidth`), working slide-out `.dashboard-sidebar` drawer, workspace switcher, and contained `.table-wrap` scrolling.

---

## 5. Loading States & Image Fallbacks

- Implemented `.aurivonShimmer` linear-gradient keyframes across `.skeleton-block`, `.skeleton-line`, `.skeleton-line--short`, `.skeleton-line--wide`, and `.skeleton-line--title` in light and dark modes (respecting `prefers-reduced-motion: reduce`).
- Fixed dead Unsplash reference (`photo-1611591475871-34a946dfbfa2`) in `curated-collections.ts` and `JewelleryImage.normalizeJewellerySrc`, synced `imgSrc` updates via `useEffect`, and retained `<Image onError>` automatic fallback to `PLACEHOLDER_JEWELLERY_IMAGE`.
- Confirmed `visibleSkeletons === 0` and `brokenImgs.length === 0` after page settle across all 84 public viewport checks.

---

## 6. Device Widths Tested & Quantitative Before/After Summary

Tested via headless Chrome CDP against the compiled production Next.js server (`http://127.0.0.1:3000`) at **all 10 required widths**:  
`320px`, `360px`, `375px`, `390px`, `414px`, `430px`, `768px`, `1024px`, `1280px`, `1440px` across `/`, `/search`, `/category/all`, `/custom-request`, `/compare`, `/login`, `/seller/login`, `/admin/login`, plus `/product/m09-choker-62582649` at `320px`, `375px`, `430px`, `1280px` (**84 public checks** + **15 authenticated portal checks**).

| Metric | Before Redesign | After Redesign |
| :--- | :--- | :--- |
| Public mobile overflow (`320px–430px`) | `+97px` to `+207px` (`scrollWidth: 527px`) | **`0px` overflow across all 84 checks (`Total checks: 84, Issues: 0`)** |
| Mobile announcement bar height | `88px` (3 stacked lines) | **`31px` (1 rotating line + Nagpur badge)** |
| Mobile header height | `116px` (header + stripped category bar) | **`59px`** |
| Broken images on `/` | `1` (`360px`) / `2` (`390px–1440px`) | **`0` broken images across all checks** |
| Fixed mobile bottom nav (`<= 820px`) | Not present | **Active (`Home`, `Categories`, `Wishlist`, `Orders`, `Account`)** |
| Authenticated portal overflow (`320px–1280px`) | Not audited previously | **`0px` overflow across Customer, Seller, Admin (`320, 375, 430, 768, 1280`)** |

---

## 7. Before & After Screenshots Captured

Saved in `04-development/Swarna-Setu/docs/operations/screenshots/`:
- **Before:** `before-home-375.png`, `before-home-320-320.png`, `before-hero-clean-375.png`, `before-cards-375.png`, `before-custom-375.png`, `before-search-375.png`, `before-pdp-375.png`, `before-footer-375.png`, `before-home-desktop-1280.png`
- **After:** `after-home-375.png`, `after-home-320-320.png`, `after-hero-clean-375.png`, `after-dark-mobile-375.png`, `after-cards-375.png`, `after-custom-375.png`, `after-search-375.png`, `after-pdp-375.png`, `after-footer-375.png`, `after-home-desktop-1280.png`, `after-customer-portal-375.png`, `after-seller-portal-375.png`, `after-admin-portal-375.png`

---

## 8. Build, Typecheck & Test Results

- `tsc --noEmit -p 04-development/Swarna-Setu/tsconfig.json`: **Passed (exit 0)**
- `npm --prefix 04-development/Swarna-Setu run lint` (`eslint .`): **Passed (exit 0)**
- `npm --prefix 04-development/Swarna-Setu run build -- --webpack`: **Passed (exit 0, all static & dynamic routes compiled)**
- Unit regression suite in sandbox (`tests/seo/seo-unit.test.ts`, `tests/discovery/discovery-unit.test.ts`, `tests/auth/session.test.ts`, `tests/security/three-portal-separation.test.ts`): **4 test files passed, 65 tests passed**
- DB-backed integration suite (`tests/auth/google-oauth.test.ts`, `tests/admin/founder-authority.test.ts`, `tests/security/three-portal-separation.test.ts`): **3 test files passed, 27 tests passed**
- Mobile interactive checks (`375px`): `.mobile-search-toggle` drawer open fits without overflow (`scrollW: 375`), `.facet-mobile-toggle` filter panel fits (`scrollW: 375`), PDP Enquiry `.modal-card` fits (`w: 355, scrollW: 375`).

---

## 9. Remaining Operational Notes / Known Limitations

1. **First-Visit Cookie Consent Banner Overlap on Tiny Screens (`320px–375px`):** The legal cookie notice was compacted substantially so mobile navigation bars stay uncovered, though on initial unconsented visits it still sits above the bottom bar until the user taps `Accept All` / `Reject Optional`.
2. **Legacy Seeded Image URL in Local Database:** `Auspicious Traditional Vati Mangalsutra 22K` still stores the retired Unsplash ID in the local `product_images` row (left untouched per the "Do not reset the database" rule); `JewelleryImage` normalizes it seamlessly in the UI.
3. **Working Tree Clean-up & Deployment Left Unexecuted:** Per instructions, changes and verification screenshots remain uncommitted in the local workspace and have not been pushed or deployed to Vercel.
