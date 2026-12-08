# AURIVON — Image Asset, Storage & Photography Audit

**Date:** 2026-12-08  
**Policy Compliance:** Zero third-party hotlinks, zero Tanishq/competitor assets, zero fabricated product records. All editorial campaign, category, collection, occasion, and fallback photography is owned locally under `public/images/` and optimized by Next.js `<Image>` (`AVIF`/`WebP` + responsive `sizes` `srcset`).

---

## 1. Existing Storage & Image Rendering Infrastructure (Preserved)

1. **Seller-Uploaded Product Media (`actions/catalogue.ts`, `/api/media/[...path]`):**
   - Private Supabase Storage buckets (`product-images`, `product-videos`, `private-kyc-documents`) remain completely intact with UUID/path-traversal validation, magic-byte inspection, MIME allowlists, and strict visibility enforcement (`product.status === "active"` AND `shop.verificationStatus === "verified"` AND `shop.sellingStatus === "active"`).
2. **`JewelleryImage` Component ([components/ui/jewellery-image.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/ui/jewellery-image.tsx)):**
   - Replaced the legacy Unsplash fallback constant (`REPLACEMENT_IMAGE`) with `PLACEHOLDER_JEWELLERY_IMAGE` (`/images/fallbacks/jewellery-default.jpg`).
   - Preserves `priority` loading for above-the-fold hero imagery, responsive `sizes`, `objectFit: "cover"`, Next.js Image Optimization for static `/images/*` assets, pass-through streaming for dynamic `/api/media/*` routes, and graceful `onError` fallback preventing broken image boxes.
3. **Homogenized Homepage Rendering:** Replaced all remaining raw `<img>` tags in [marketplace-home-view.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/marketplace-home-view.tsx) (categories, collections, showroom covers, showroom logos, and custom banner) with `<JewelleryImage />`.

---

## 2. Owned Visual Asset Inventory (`public/images/`)

| File Path | Category | Size | Purpose & Responsive Placement |
| --- | --- | --- | --- |
| `public/images/campaigns/hero-bridal-desktop.jpg` | Campaign Hero (16:9) | 724.4 KB | Primary Hero Slide 1 (Desktop/Tablet Widescreen) |
| `public/images/campaigns/hero-bridal-mobile.jpg` | Campaign Hero (3:4) | 793.5 KB | Primary Hero Slide 1 (Dedicated Mobile Portrait Crop `<= 820px`) |
| `public/images/campaigns/hero-everyday-desktop.jpg` | Campaign Hero (16:9) | 738.8 KB | Secondary Hero Slide 2 (Desktop/Tablet Widescreen) |
| `public/images/campaigns/hero-everyday-mobile.jpg` | Campaign Hero (3:4) | 641.2 KB | Secondary Hero Slide 2 (Dedicated Mobile Portrait Crop `<= 820px`) |
| `public/images/campaigns/campaign-bridal-festive.jpg` | Campaign / Collection | 145.4 KB | Wedding Collection & Catalogue Default Header Banner |
| `public/images/campaigns/campaign-gifting.jpg` | Campaign / Collection | 136.5 KB | *Thoughtful Gifts* Campaign & Gifting Collection/Occasion |
| `public/images/campaigns/campaign-heritage.jpg` | Campaign / Collection | 172.9 KB | *Crafted for Special Moments* Campaign & Traditional Collection |
| `public/images/campaigns/campaign-minimal.jpg` | Campaign / Collection | 159.5 KB | *Everyday Elegance* Campaign, Daily Wear & Fashion Jewellery |
| `public/images/categories/cat-earrings.jpg` | Category (1:1) | 788.6 KB | Earrings Category, Festive Occasion & Under ₹50K Tile |
| `public/images/categories/cat-necklaces.jpg` | Category (1:1) | 841.0 KB | Necklaces Category, Gold/Gemstones Material & Festive Collection |
| `public/images/categories/cat-rings.jpg` | Category (1:1) | 126.1 KB | Rings Category, Platinum Material & Engagement Occasion |
| `public/images/categories/cat-pendants.jpg` | Category (1:1) | 147.8 KB | Pendants Category, Anniversary Occasion & Artificial/Fashion Tile |
| `public/images/categories/cat-bangles.jpg` | Category (1:1) | 124.5 KB | Bangles Category & New Arrivals Collection Cover |
| `public/images/categories/cat-chains.jpg` | Category (1:1) | 164.1 KB | Chains Category |
| `public/images/categories/cat-mangalsutra.jpg` | Category (1:1) | 155.3 KB | Mangalsutras & Kolhapuri Saaj Category Tiles |
| `public/images/categories/cat-bridal.jpg` | Category (1:1) | 150.5 KB | Bridal Sets Category, Wedding Occasion & Custom Studio Callout |
| `public/images/categories/cat-diamonds.jpg` | Category (1:1) | 142.8 KB | Diamonds Category/Material & Modern Minimal Collection |
| `public/images/categories/cat-silver.jpg` | Category (1:1) | 149.7 KB | Bracelets, Anklets & 925 Sterling Silver Tiles |
| `public/images/categories/cat-traditional.jpg` | Category (1:1) | 139.7 KB | Nose Pins, Traditional Earrings & Gold Jhumkas |
| `public/images/fallbacks/jewellery-default.jpg` | Fallback (1:1) | 112.0 KB | Default graceful product image fallback (`PLACEHOLDER_JEWELLERY_IMAGE`) |
| `public/images/fallbacks/showroom-default.jpg` | Fallback (3:2) | 205.3 KB | Default showroom storefront cover fallback (`PLACEHOLDER_SHOP_COVER`) |

---

## 3. Codebase Hotlink Elimination Check

- Verified via workspace grep across `app/`, `components/`, and `lib/`:
  - **0** component hero/category/collection/fallback strings hotlink Unsplash or external domains.
  - Remaining string allowlist references in [jewellery-image.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/ui/jewellery-image.tsx), [media-security.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/catalogue/media-security.ts), and [headers.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/security/headers.ts) are strictly security/CSP/legacy-seed compatibility rules.
- Headless Chrome verification across all 10 viewports confirmed **37/37** rendered homepage images decoded cleanly (`brokenImgs: []`, `failedImageRequests: []`).
