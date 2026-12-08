# AURIVON — Mobile & Multi-Viewport Responsiveness QA Report

**Audit Date:** 2026-12-08  
**Method:** Headless Google Chrome (`--headless=new`) driven via Chrome DevTools Protocol against the freshly compiled production build (`npx next start` on `127.0.0.1:3115`)  
**Total Viewports Tested:** 10 (`320px` through `1440px`)  
**Total Routes Checked:** 14 customer, discovery, guide, legal, and portal login routes

---

## 1. Responsive Breakpoint Matrix (`/`)

| Viewport Name | Dimensions | Mobile Mode | Horizontal Overflow (`scrollWidth - innerWidth`) | Visible `<img>` Count | Broken Images (`naturalWidth === 0`) | Sticky Quick Search Visible | Key Sections Present |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `mobile-320` | `320 × 680` | Yes (`2x`) | `0px` (`320 / 320`) | 37 | **0** | Yes | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `mobile-360` | `360 × 780` | Yes (`2x`) | `0px` (`360 / 360`) | 37 | **0** | Yes | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `mobile-375` | `375 × 812` | Yes (`2x`) | `0px` (`375 / 375`) | 37 | **0** | Yes | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `mobile-390` | `390 × 844` | Yes (`2x`) | `0px` (`390 / 390`) | 37 | **0** | Yes | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `mobile-414` | `414 × 896` | Yes (`2x`) | `0px` (`414 / 414`) | 37 | **0** | Yes | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `mobile-430` | `430 × 932` | Yes (`2x`) | `0px` (`430 / 430`) | 37 | **0** | Yes | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `tablet-768` | `768 × 1024` | Yes (`2x`) | `0px` (`768 / 768`) | 37 | **0** | Yes | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `tablet-1024` | `1024 × 768` | No (`1x`) | `0px` (`1009 <= 1024`) | 37 | **0** | No (Desktop bar active) | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `desktop-1280` | `1280 × 800` | No (`1x`) | `0px` (`1265 <= 1280`) | 37 | **0** | No (Desktop bar active) | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |
| `desktop-1440` | `1440 × 900` | No (`1x`) | `0px` (`1425 <= 1440`) | 37 | **0** | No (Desktop bar active) | Hero, Categories, Collections, Occasions, Campaigns, Assurance, Footer |

---

## 2. Interactive Controls, Route Navigation & Portal Isolation

- **Hero Campaign Slide Switcher:** Clicked `.hero-slide-arrow[aria-label="Next campaign slide"]` on `1440px` — verified `#hero-title` transitioned cleanly from `"Timeless Jewellery from Trusted Showrooms"` to `"Everyday Grace Crafted to Stay"`.
- **Mobile Navigation Drawer (`375px`):** Clicked `.mobile-menu-button` — verified `.mobile-menu-drawer` opened and closed cleanly (`mobileMenuOpened: true`).
- **Shopping Bag Drawer (`375px`):** Clicked `Open shopping bag` — verified `.saved-drawer` opened and closed cleanly (`cartDrawerOpened: true`).
- **Console & Network Cleanliness:** `consoleErrors: []` (**0 uncaught JS errors**), `failedImageRequests: []` (**0 HTTP >= 400 image failures**).

### Verified Routes Summary
| Requested Path | Final Path | Page Title | Horizontal Overflow | Broken Images |
| --- | --- | --- | --- | --- |
| `/` | `/` | `AURIVON — Jewellery, made closer` | `0px` | 0 |
| `/category/earrings` | `/category/earrings` | `Collection Temporarily Unavailable \| AURIVON` *(DB offline graceful state)* | `0px` | 0 |
| `/collections` | `/collections` | `Curated Jewellery Collections \| AURIVON` | `0px` | 0 |
| `/collections/wedding` | `/collections/wedding` | `Wedding Edit Collection \| AURIVON` | `0px` | 0 |
| `/search?q=gold` | `/search` | `Search Results for "gold" \| AURIVON` | `0px` | 0 |
| `/shops` | `/shops` | `Verified Jewellers Directory \| AURIVON` | `0px` | 0 |
| `/compare` | `/compare` | `Compare Jewellery Pieces \| AURIVON` | `0px` | 0 |
| `/custom-request` | `/login` *(auth gate intact)* | `Customer Sign In \| AURIVON` | `0px` | 0 |
| `/customer/wishlist` | `/login` *(auth gate intact)* | `Customer Sign In \| AURIVON` | `0px` | 0 |
| `/login` | `/login` | `Customer Sign In \| AURIVON` | `0px` | 0 |
| `/seller/login` | `/seller/login` | `Jeweller Showroom Login \| AURIVON` | `0px` | 0 |
| `/admin/login` | `/admin/login` | `Administrator Governance Login \| AURIVON` | `0px` | 0 |
| `/help` | `/help` | `Help Centre & How AURIVON Works \| AURIVON` | `0px` | 0 |
| `/legal/about` | `/legal/about` | `About AURIVON \| AURIVON` | `0px` | 0 |

---

## 3. Issues Caught During Visual Review & Resolved

1. **`320px` Header Brand Tagline Truncation:** Initial capture at `320px` ellipsized `"JEWELLERY, MADE CLOS..."`. Reduced `.brand-mark` (`30px`) and `.brand-copy small` (`7px`, `0.08em` tracking) at `@media (max-width: 360px)` so the complete tagline renders unclipped.
2. **DB-Offline `"0 Verified Showrooms"` & Empty Collections Fallback:** Hero now displays `"Verified Independent Showrooms"` cleanly when shop count is `0`, and [app/page.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/page.tsx) populates fallback category tiles (`12` symmetric tiles) and `8` Curated Collection tiles while displaying a customer-friendly reconnect notice rather than raw Prisma error details.
3. **Asymmetric 8-Tile Category Grid Row:** Expanded fallback primary categories from 8 to 12 so desktop 6-column view forms two balanced rows without orphaned tiles.

---

## 4. Captured Screenshots (Mobile, Tablet & Desktop)

- **Mobile (`320 × 680`):** [redesign-home-mobile-320.png](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/docs/operations/screenshots/redesign-home-mobile-320.png)
- **Mobile Above-the-Fold (`375 × 812`):** [redesign-home-mobile-375.png](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/docs/operations/screenshots/redesign-home-mobile-375.png)
- **Mobile Full Scroll (`375 × 812`):** [redesign-home-mobile-375-full.png](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/docs/operations/screenshots/redesign-home-mobile-375-full.png)
- **Tablet Portrait (`768 × 1024`):** [redesign-home-tablet-768.png](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/docs/operations/screenshots/redesign-home-tablet-768.png)
- **Desktop Hero (`1440 × 900`):** [redesign-home-desktop-1440.png](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/docs/operations/screenshots/redesign-home-desktop-1440.png)
- **Desktop 12-Tile Category Grid (`1440 × 900`):** [redesign-home-desktop-1440-lower.png](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/docs/operations/screenshots/redesign-home-desktop-1440-lower.png)
- **Curated Collections Showcase (`1280+`):** [redesign-collections-desktop.png](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/docs/operations/screenshots/redesign-collections-desktop.png)

**Verification Note:** Mobile Lighthouse score & live-DB `/product/[id]` PDP inspection with seeded product images remain to be measured against an active Postgres database (local `supabase_db_Swarna-Setu` or staging).
