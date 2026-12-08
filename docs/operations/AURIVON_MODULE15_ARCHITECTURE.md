# AURIVON — MODULE 15 ARCHITECTURE
## Fashion-First Multi-Vendor Marketplace Evolution

**Date:** 2026-12-08  
**Scope:** Local development workspace (`04-development/Swarna-Setu`)  
**Change Control:** Implemented cleanly inside existing Next.js App Router + Prisma + Supabase PostgreSQL architecture. Zero production DB writes, zero production migrations, zero live courier/payment bookings, zero Git push/deploy actions.

---

## 1. Strategic Architecture Summary

AURIVON extends its multi-vendor jewellery marketplace to strengthen **artificial, imitation, oxidised, gold-plated, sterling silver, and everyday fashion jewellery** ready-stock commerce and **Nagpur hyperlocal same-day delivery**, while **preserving 100% of fine gold jewellery workflows** (dynamic bullion rate pricing, purity codes, making/wastage charges, and showroom quotation flows).

### Core Invariant: Material vs. Purchase Mode Independence
- **Rule:** Material type NEVER dictates purchase mode.
  - Artificial / fashion ready-stock can be `DIRECT_PURCHASE`.
  - Artificial custom pieces can be `QUOTATION_REQUIRED`.
  - Fine gold defaults to showroom quotation (`QUOTATION_REQUIRED`) when dynamic/unconfigured, OR supports `DIRECT_PURCHASE` / `BOTH` whenever a seller explicitly configures fixed/confirmed pricing and ready stock.
- Implemented in [`lib/catalogue/purchasing.ts`](../../lib/catalogue/purchasing.ts) (`resolveProductPurchasePolicy`) and backed by explicit DB column `products.purchase_mode` (`direct_buy`, `quote_only`, `both`) alongside legacy `metadata.purchaseMode`.

---

## 2. Database & Migration Design (Forward-Only Additive)

Migration file: [`supabase/migrations/20261208000001_module15_fashion_first_evolution.sql`](../../supabase/migrations/20261208000001_module15_fashion_first_evolution.sql)  
Prisma Client schema: [`prisma/schema.prisma`](../../prisma/schema.prisma)

| Area | Schema Additions / Changes | Security / Integrity Guardrails |
| :--- | :--- | :--- |
| **`public.shops`** | `is_featured`, `featured_rank` | Indexed partial index on featured verified shops |
| **`public.products`** | `material_type`, `purchase_mode`, `compare_at_price`, `fixed_price_inr`, `same_day_eligible`, `prep_time_minutes`, `customisable`, `is_featured`, `featured_rank`, `style_tags`, `occasion_tags` | `CHECK` constraints enforce positive prices and valid purchase modes; non-destructive backfill from `metadata.purchaseMode` |
| **`public.product_variants`** *(New)* | Optional variant/SKU matrix (`sku`, `title`, `option_name`, `option_value`, `price_inr`, `compare_at_price`, `gross_weight`, `is_default`, `is_active`) | `ENABLE` & `FORCE ROW LEVEL SECURITY`; per-shop partial unique index on normalized SKU; shop-scoped write RLS |
| **`public.product_inventory`** | `variant_id`, `quantity_sold`, `last_restocked_at` | `CHECK (quantity_sold >= 0)`; partial variant index & low-stock index |
| **`public.orders`** | `reserved_until`, `delivery_speed` (`same_day \| standard \| collection`), `inventory_committed_at`, `inventory_released_at` | `CHECK` constraint on `delivery_speed`; atomic reservation TTL & idempotent commit/release stamps |
| **`public.shop_delivery_settings`** | `city` (default `Nagpur`), `origin_pincode`, `same_day_enabled`, `same_day_cutoff_time`, `same_day_fee`, `same_day_free_threshold`, `same_day_prep_minutes`, `max_delivery_distance_km`, `same_day_pincodes`, `delivery_suspended`, `suspension_reason` | Non-negative fees; prep minutes bounded `0..1440`; zero fabricated PIN coverage |
| **`public.delivery_zones`** *(New)* | City/zone PIN configuration seeded with 4 configurable Nagpur zones (`NGP-CENTRAL`, `NGP-WEST`, `NGP-SOUTH`, `NGP-EAST-NORTH`) | `ENABLE` & `FORCE ROW LEVEL SECURITY`; `same_day_supported = false` until admin + partner verify live launch |
| **Taxonomy Seed** | Added `Oxidised Jewellery`, `Minimal / Daily Wear`, `Hair Accessories`, `Other Accessories`, secondary `Gold Jewellery` + fashion `style`/`occasion` options | Idempotent `ON CONFLICT (slug) DO NOTHING` & `NOT EXISTS` inserts |

---

## 3. Classification of Implementation Status

- **Implemented:** Additive forward-only SQL migration; Prisma schema & Client generation (`v6.19.3`); Material & Compare-At domain module; Variant + Fixed-Price sync helper; Atomic SQL inventory reservation/commit/restock engine; Module 09B Same-Day Eligibility Engine & third-party partner fail-closed registry; Seller Modal/Delivery/Low-Stock upgrades; Admin Zone/Partner/Analytics extensions; Fashion-First Customer Cards, Discovery Filters, Homepage Rails, and PDP PIN checker.
- **Tested locally:** TypeScript (`npx tsc --noEmit`), ESLint (`npm run lint`), 14 non-DB Vitest unit suites (including `tests/catalogue/module15-fashion-first.test.ts`), production webpack build (`npx next build --webpack`), and headless Chrome multi-viewport visual QA.
- **Not tested against live DB:** Local Docker Desktop (`com.docker.service`) was stopped on host (`127.0.0.1:54322` unreachable), so applying `20261208000001_module15_fashion_first_evolution.sql` and running DB-backed E2E Vitest suites remains pending local Docker start.
- **Requires external credentials:** Third-party hyperlocal/courier partner live dispatch APIs (`shadowfax_hyperlocal`, `borzo_local`, `porter_local`, `delhivery_express`, `shiprocket_agg`) and production payment gateway credentials.
- **Requires founder decision:** Nagpur same-day zone PIN activation, cut-off times, same-day fee schedule, and initial featured shops/products curation.
- **Requires production deployment:** Executing migration against Supabase production DB via CI/CD, connecting Vercel production env vars, and verification on live traffic.
