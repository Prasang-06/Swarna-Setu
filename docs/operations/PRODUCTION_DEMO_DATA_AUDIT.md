# AURIVON — Production Demo Data Audit & Cleanup Preparation Report

**Audit Date:** 2026-12-02  
**Workspace:** `04-development/Swarna-Setu`  
**Audit Scope:** Full codebase, Prisma schema & seeds, Supabase migrations & config, developer/test scripts, automated test fixtures, adapters/providers, and frontend/localStorage layers.  
**Execution Mode:** **Strictly Read-Only Audit & Preparation.** Zero records deleted, zero `TRUNCATE`/`DELETE`/`DROP` queries run, zero migrations modified, and no Supabase resets performed.

---

## 0. Live Database Connectivity Status (Important Verification Constraint)

- **Attempted Read-Only Check:** TCP connectivity probe to configured `DATABASE_URL` endpoint (`127.0.0.1:54322`) returned **`ECONNREFUSED`**, and `/api/health` returned **HTTP `503`** (`Can't reach database server at 127.0.0.1:54322`).
- **Impact on Live Row Inspection:** Because local Docker Desktop / PostgreSQL is currently stopped in this environment, **live row counts and actual row UUIDs in PostgreSQL `public.*` and `auth.users` could not be queried at runtime.**
- **What This Audit Provides:**
  1. Complete **source-origin inventory** of every deterministic demo/seed/test/mock record defined in Prisma seeds, SQL migrations, developer scripts, test suites, adapters, and UI code.
  2. Complete **table-by-table classification across all 59 Prisma `public.*` models + `auth.users` + `storage.buckets`**, distinguishing what must be **preserved** vs **cleaned up** vs **founder-confirmed**.
  3. **Read-only SQL diagnostic queries** (Section 10) for the founder/DBA to capture live counts and inspect real vs demo rows before approving any cleanup.
  4. **Dependency-safe, trigger-aware cleanup order** and **backup & recovery plan** (Sections 8–9).

---

## 1. Record Classification Framework

Every record source and database table is classified using the 4 mandatory categories:

- **Class A — Confirmed demo/test data:** Seeded sample showrooms, demo products, fake customer enquiries, `*.example.com` / `*@aurivon.test` / `*@swarnasetu.demo` accounts, ephemeral E2E test records, mock courier/payment fixtures, legacy demo modules.
- **Class B — Genuine operational data:** Real customer accounts (e.g., signed-in Google OAuth or registered customers), genuine verified jewellers onboarding for launch, genuine admin operators, authentic orders/quotations/addresses/audit trails belonging to real users.
- **Class C — System configuration or reference data:** Prisma migrations ledger, RBAC permissions & role mappings, portal maintenance defaults, 3-level jewellery category taxonomy, attribute definitions & options, baseline `platform_settings` policies, `subscription_plans` catalog tiers, Supabase Storage bucket definitions & RLS policies.
- **Class D — Uncertain — requires founder review:** Any record created during manual QA/UAT without explicit `SEED-`/`ENQ-SEED-`/`@aurivon.test`/`@example.com` markers (for example, `batukbhai-sons` / `rokde-jewellers` if real partner agreements exist vs seed data; founder-created admin/seller Google OAuth profiles; manual gold-rate entries; privacy/grievance audit entries).

---

## 2. Database & Seed Script Inspection

### 2.1 Seed & Configuration Files Inventory

| File Path | Purpose | Production Safeguard? | Findings & Risk Level |
| :--- | :--- | :--- | :--- |
| `prisma/seed.ts` (L1–1587) | Invoked by `npm run db:seed` (`prisma db seed` via `npx tsx prisma/seed.ts`) | **NONE (CRITICAL)** | Auto-loads `.env.local`/`.env` if `DATABASE_URL` is unset (L5–24). Mixes **Class C** RBAC/taxonomy/settings (L31–978) with **Class A** demo showrooms, demo products, stock seeds, and sample enquiry (L980–1575). Also calls `productImage.deleteMany` (L1434) and non-idempotent `enquiry.create` (`ENQ-SEED-000001`, fails on rerun). |
| `package.json` (L13, L39–41) | `"db:seed": "prisma db seed"` / `"seed": "npx tsx prisma/seed.ts"` | **NONE** | No `seed:prod` vs `seed:dev` split. Also `tsx` is executed via `npx` rather than pinned in dependencies. |
| `supabase/config.toml` (L67–72) | `[db.seed] enabled = true`, `sql_paths = ["./seed.sql"]` | Local CLI only | **File missing:** `supabase/seed.sql` does not exist on disk. |
| `supabase/migrations/*.sql` (19 files) | Schema, RLS, immutability triggers, and reference inserts | **Class C Only** | Seeds only permissions, role-permission mappings, portal states, initial categories, baseline `platform_settings`, storage buckets (`private-kyc-documents`, `public-jewellery-media`, `private-custom-references`), and 3 `subscription_plans` (`starter_pilot`, `standard_atelier`, `heritage_enterprise`). Zero fake shops, users, or products. |
| `lib/seed.ts` (L1–996) | Legacy static demo dataset (unimported by Next.js app) | **NONE** | Contains fake showrooms (`shop-sona`, `shop-aarika`, `shop-rajwada`, `shop-pending`), 13 products (`prod-001`..`013`), fake ratings (`4.9`/`4.8`) & review counts (`142`/`98`/`236`), 5 demo orders (`SS-26041` etc.), 4 payments (`PAY-9102` etc.), 1 refund, 2 disputes, 2 reviews, 4 jobs, 1 grievance, 6 demo users (`USR-001`..`006`), notifications, and audit logs. Imported only by `scripts/verify-recommendations.mjs`. |
| `lib/auth.ts` (L25–90, L133–296) | Legacy localStorage auth helper (unimported by Next.js app) | **NONE** | Hardcodes 5 plaintext demo credentials (`priya@example.com`/`password123`, `owner@sona.example`, `hello@aarika.example`, `contact@meera.example`, `admin@swarnasetu.demo`/`adminsecure123`) and `localStorage` keys. Not used by live Supabase SSR login pages. |
| `lib/pricing.ts` (L12–19) | Legacy Nagpur bullion rates (unimported by live pricing) | **NONE** | Hardcodes `NAGPUR_BENCHMARK_RATES` (`gold24k: 7830`, etc., dated `2026-10-13`). Live app uses `lib/pricing/gold-rate-service.ts` + DB. |
| `scripts/verify-acceptance.mjs` | Dev verification harness | CLI dev script | Uses inline mock objects (`QT-2601-V1`, `shop-sona`, `ORD-1..3`, `PAY-1001`). No DB mutation. |
| `scripts/verify-portal-separation.mjs` | Static grep script | CLI dev script | Still expects deprecated legacy references in `lib/auth.ts` and `app/seller/login/page.tsx`. |
| `scripts/verify-recommendations.mjs` | Dev verification harness | CLI dev script | Imports `seedProducts` from `lib/seed.ts`. |

### 2.2 Confirmed Demo Records Created by `prisma/seed.ts` (Lines 980–1575)

*(Note: UUID `id` columns are database-generated at seed runtime; use the exact unique identifiers below in staging/live SQL inspection.)*

| Table | Identifier / Key | Source & Ownership | Classification | Dependencies & Cleanup Impact |
| :--- | :--- | :--- | :--- | :--- |
| `shops` | `slug = 'batukbhai-sons'` ("Batukbhai Sons Jewellers", `concierge@batukbhai.com`, `https://batukbhai.example.com`) | `prisma/seed.ts:983–994` | **A** *(or **D** only if real Nagpur partner onboarded with this slug)* | Parent of `shop_operating_hours`, `shop_branches`, `products`, `enquiries`, `product_pricing_profiles`. Wait for founder confirmation if keeping showrooms vs pure clean launch. |
| `shops` | `slug = 'rokde-jewellers'` ("Rokde Jewellers", `customercare@rokdejewellers.com`, `https://rokde.example.com`) | `prisma/seed.ts:996–1007` | **A** *(or **D**)* | Same dependency tree as above. |
| `shops` | `slug = 'sarafa-ateliers'` ("Nagpur Sarafa Ateliers", `info@sarafa-guild.example.com`, `under_review`/`pending`) | `prisma/seed.ts:1009–1020` | **A** (Confirmed Demo — `.example.com` domain) | Pending showroom awaiting KYC review. |
| `shop_operating_hours` | 14 rows (`shop_id IN ('batukbhai-sons', 'rokde-jewellers')`, Mon–Sun) | `prisma/seed.ts:1034–1053` | **A** | `ON DELETE CASCADE` from `shops`. |
| `shop_branches` | `slug IN ('dharampeth-flagship', 'mahal-heritage')` | `prisma/seed.ts:1055–1078` | **A** | Protected by `trg_shop_branches_enforce_invariants` & referenced by `product_inventory` / `inventory_movements` (`ON DELETE RESTRICT`). |
| `products` | `sku = 'BJS-SAAJ-001'` (`slug = 'kolhapuri-saaj-batukbhai-01'`), `BJS-RNG-002` (`solitaire-engagement-ring-02`), `ROK-MNG-003` (`traditional-vati-mangalsutra-03`), `ROK-BNG-004` (`heritage-vaki-bangle-pair-04`) | `prisma/seed.ts:1102–1359` | **A** | Referenced by `product_images`, `product_attribute_values`, `product_pricing_profiles`, `product_price_snapshots`, `product_inventory`, `inventory_movements` (`RESTRICT`), `enquiries`. |
| `product_inventory` | 3 rows for `BJS-SAAJ-001` (4), `BJS-RNG-002` (3), `ROK-MNG-003` (2), `binLocation = 'VAULT-A1'` | `prisma/seed.ts:1361–1380` | **A** | Referenced by `inventory_movements` (`ON DELETE RESTRICT`). |
| `inventory_movements` | 3 rows (`movement_type = 'initial_seed'`, `reference_code LIKE 'SEED-%'`, reason `"Initial seeded flagship showroom stock"`) | `prisma/seed.ts:1381–1397` | **A** | **IMMUTABLE TRIGGER:** Protected by `trg_inventory_movements_immutable` (`BEFORE UPDATE OR DELETE` raises exception). Blocks deleting `products`, `product_inventory`, or `shop_branches`. |
| `product_attribute_values` | Attribute rows tied to the 4 demo SKUs | `prisma/seed.ts:1401–1430` | **A** | `ON DELETE CASCADE` from `products`. |
| `product_images` | 4 rows pointing to `https://images.unsplash.com/photo-...` for the 4 demo SKUs | `prisma/seed.ts:1433–1444` | **A** | `ON DELETE CASCADE` from `products`. |
| `product_pricing_profiles` | 4 rows attached to the 4 demo SKUs (`BJS-SAAJ-001`, `BJS-RNG-002`, `ROK-MNG-003`, `ROK-BNG-004`) | `prisma/seed.ts:1447–1554` | **A** | `ON DELETE CASCADE` from `products`. |
| `product_price_snapshots` | 1 snapshot for `ROK-BNG-004` (₹485,000 fixed manual price) | `prisma/seed.ts:1527–1552` | **A** | References `products` and `product_pricing_profiles`. |
| `enquiries` | `reference_number = 'ENQ-SEED-000001'` (`Ananya Deshmukh`, `ananya.d@example.com`, `+919822334455`) | `prisma/seed.ts:1559–1575` | **A** (Confirmed Demo — `ENQ-SEED-*` & `@example.com`) | References `shops` and `products`. |

### 2.3 Default Administrator Bootstrap Logic

- **Observed Implementation:** **Zero hardcoded or auto-bootstrapped admin users exist in migrations, `prisma/seed.ts`, or active auth actions.**
- Active authentication (`actions/auth.ts`, `lib/auth/session.ts`) and Postgres trigger `public.handle_new_user()` (`20261106000001_foundation_schema.sql`) create `public.profiles` rows with `account_status = 'active'` ONLY — **never** `platform_role_assignments`.
- `app/admin/login/page.tsx` explicitly disables self-registration. Production `super_admin` assignment must be executed via controlled DBA SQL insert referencing a real Supabase `auth.users` ID.
- **Note on Legacy File:** Unimported `lib/auth.ts` lists `admin@swarnasetu.demo` (`USR-005`) and must be deleted or moved out of `lib/` prior to launch.

---

## 3. Complete Table-by-Table Audit & Classification (59 Prisma Tables + Auth & Storage)

Because live PostgreSQL (`127.0.0.1:54322`) is stopped, **`Live Count` is recorded as `Unverified (DB offline)`** until checked with Section 10's read-only queries. Expected baseline provenance from migrations/seeds/tests is documented per table:

| Database Table | Expected Seed / Dev Provenance | Classification | Keep vs Clean Guidance |
| :--- | :--- | :--- | :--- |
| `platform_permissions` | Migration `20261106000001`, `20261112000001`, `20261113000001` + `seed.ts` | **C** | **PRESERVE** (Essential RBAC permissions) |
| `platform_role_permissions` | Migration `20261112000001`, `20261113000001` + `seed.ts` | **C** | **PRESERVE** (Essential role mappings) |
| `shop_permissions` | Migrations `20261106000001`..`20261113000001` + `seed.ts` | **C** | **PRESERVE** (Essential showroom permissions) |
| `portal_maintenance_states` | Migration `20261106000001` + `seed.ts` (`customer`, `jeweller`, `admin`) | **C** | **PRESERVE** |
| `categories` | Migration `20261106000001` + `seed.ts` (44 taxonomy nodes: 17 root, 14 sub, 13 product types) | **C** | **PRESERVE** (Protected by `trg_categories_prevent_delete_when_in_use`) |
| `attribute_definitions` | `seed.ts` (24 jewellery attribute specs) | **C** | **PRESERVE** |
| `attribute_options` | `seed.ts` (~103 option values) | **C** | **PRESERVE** |
| `category_attributes` | `seed.ts` (~268 hierarchical bindings) | **C** | **PRESERVE** |
| `platform_settings` | Migrations + `seed.ts` (`platform.info`, `pricing.policy`, `onboarding.kyc_policy`, `catalogue.inventory_policy`) | **C** | **PRESERVE** (Audit `pricing.policy` to ensure `providerLicenseConfirmed` reflects real prod approval) |
| `subscription_plans` | Migration `20261115000001` (`starter_pilot`, `standard_atelier`, `heritage_enterprise`) | **C** | **PRESERVE** (Verify commercial pricing status before seller billing activation) |
| `supabase_migrations.schema_migrations` | Supabase CLI ledger (19 migrations) | **C** | **NEVER DELETE OR MODIFY** |
| `storage.buckets` (`public-jewellery-media`, `private-kyc-documents`, `private-custom-references`) | Migrations `20261109000004`, `20261109000005`, `20261111000001` | **C** (Buckets) / **A or D** (Objects) | **PRESERVE Buckets & RLS**; audit any test media objects inside buckets matching test shops/users. |
| `auth.users` & `profiles` | Created by real logins (Google OAuth / signup) OR E2E test runs (`*@example.com`, `*@aurivon.test`, `TestPassword!2026`) | **B** / **A** / **D** | Remove **Class A** (`@aurivon.test`, `@example.com`, test prefixes); founder-verify **Class D** manual dev accounts; preserve real customers & admins (**B**). |
| `platform_role_assignments` | Real admins (**B**) OR test fixtures assigning `super_admin` to `m08-*@aurivon.test` / `mvp.admin.*@example.com` (**A**) | **B** / **A** / **D** | Remove test admin assignments only after verifying genuine `super_admin` exists! |
| `shops`, `shop_operating_hours`, `shop_branches`, `shop_memberships`, `shop_membership_permissions`, `shop_status_history`, `shop_onboarding_applications`, `shop_kyc_documents`, `shop_invitations`, `shop_delivery_settings` | `prisma/seed.ts` (3 Nagpur shops + branches/hours) + E2E fixtures (`m05b-*`, `m07-*`, `m08-*`, `m09-*`, `m09b-*`, `d6-*`, `atelier-test-*`, `MVP Test Atelier *`) | **A** / **B** / **D** | **Founder Decision Required** on `batukbhai-sons` and `rokde-jewellers` if real partner profiles vs seed data; delete all `sarafa-ateliers` & test-run shops via controlled sequence. |
| `products`, `product_images`, `product_attribute_values`, `product_inventory`, `inventory_movements`, `product_pricing_profiles`, `product_price_snapshots` | `prisma/seed.ts` (4 SKUs `BJS-*`/`ROK-*`) + test fixtures (`shop-b-choker`, `MVP-*`, `dbuy-*`, etc.) | **A** / **B** / **D** | `inventory_movements` is append-only (`trg_inventory_movements_immutable`) with `RESTRICT` FKs to `products`, `product_inventory`, and `shop_branches`. |
| `gold_rate_records` | Manual or E2E test gold rate entries | **A** / **B** / **D** | Protected by `ON DELETE RESTRICT` from `product_price_snapshots` and `quotations`. Clean dependent quotations/snapshots first, or preserve verified rate history. |
| `enquiries`, `enquiry_internal_notes`, `enquiry_status_history`, `enquiry_reports`, `custom_jewellery_requests`, `custom_request_attachments`, `quotations`, `quotation_status_history` | `ENQ-SEED-000001` (`ananya.d@example.com`) + `priya.sharma@example.com` + E2E tests | **A** / **B** | `quotations` has immutability trigger (`trg_quotations_immutable`) for issued/accepted quotations. |
| `orders`, `order_items`, `order_status_history`, `payments`, `payment_events`, `order_cancellation_requests`, `order_refund_requests`, `order_disputes`, `customer_addresses`, `order_delivery_details`, `shipments`, `shipment_events` | E2E tests (`m09-*`, `m09b-*`, `m12-*`, `dbuy-*`, `mock_gateway`, `mock_courier`, `MCK-*`) or local QA orders | **A** / **B** | `order_status_history` is append-only (`trg_order_status_history_no_update`); extensive `ON DELETE RESTRICT` chains between orders, payments, refunds, disputes, shipments, addresses, shops, and profiles. |
| `shop_subscriptions`, `subscription_history`, `subscription_invoices`, `subscription_payments`, `subscription_adjustments` | E2E tests (`module11`, `mock_billing_gateway`, `test_gateway`) or seller test requests | **A** / **B** | Invoices, adjustments, and payments have `ON DELETE RESTRICT` referencing `shop_subscriptions`, `subscription_plans`, and `shops`. |
| `notifications`, `notification_preferences`, `notification_outbox`, `admin_broadcasts` | Test notifications + outbox entries (`provider = 'mock_adapter'`) | **A** / **B** / **D** | `admin_broadcasts.initiator_admin_id -> profiles(id) ON DELETE RESTRICT`. Note `module10` E2E calls `deleteMany({})` on `notification_outbox` (do NOT run test suite against staging/prod!). |
| `customer_wishlist_items`, `customer_recently_viewed` | Test accounts or local guest sync during QA | **A** / **B** | `ON DELETE CASCADE` when parent `profiles` or `products` deleted. |
| `analytics_events` | Local browsing (`page_view`, etc.) + E2E test analytics events (`module12`) + legal tests | **A** / **D** | Inspect before go-live: pre-launch dev clicks skew seller/admin metrics if retained into launch. Founder should confirm whether to clear pre-launch `analytics_events`. |
| `audit_logs` | Test audit logs (`test-update-target`, `test-delete-target`, privacy/grievance test submissions, onboarding test mutations) + genuine admin actions | **A** / **B** / **D** | **IMMUTABLE TRIGGER:** `trg_audit_logs_no_update` blocks `DELETE`/`UPDATE`; `actor_id` & `shop_id` use `ON DELETE RESTRICT`. Because audit logs enforce legal traceability, **do NOT delete `audit_logs` tied to genuine operations**; only remove confirmed test rows inside an audited maintenance window or avoid deleting profiles/shops that carry real audit history. |

*Note on Missing Feature Tables:* `prisma/schema.prisma` contains **no review/rating tables** and **no coupon/promo code tables**. Therefore there are zero DB-level fake reviews or test coupons to purge.

---

## 4. Automated Test Fixtures Audit (`tests/`)

All DB-backed E2E suites load `.env.local` and target `DATABASE_URL` directly:

- **Synthetic / E2E Email & Domain Patterns (Safe Identification Markers):**
  - `*@aurivon.test` (`m08-*`, `m09-*`, `m09b-*`, `module10`, `module11`, `dbuy-*`)
  - `*@example.com` (`jeweller.a@example.com`, `priya.sharma@example.com`, `ananya.d@example.com`, `mvp.*@example.com`, `m05b.*@example.com`, `m07.*@example.com`, `pricing.*@example.com`, `disc.*@example.com`, `ownera/ownerb/customer/admin.*@example.com`)
  - Hardcoded test UUIDs (`tests/database/catalogue-security.test.ts`): `a1111111-1111-1111-1111-111111111111`, `b1111111-1111-1111-1111-111111111111`
  - Unit-only mock UUIDs (`tests/catalogue/direct-buy.test.ts`): `00000000-0000-4000-8000-000000000001`/`010`/`020` (`royal-art-jewellers`) — pure in-memory, not persisted to DB.
  - Shop slug prefixes from tests: `test-heritage-jewellers-a`, `test-royal-ateliers-b`, `m08-shop-*`, `m09-shop-*`, `m09b-shop-*`, `m05b-shop-*`, `m07-shop-*`, `pricing-shop-*`, `d6-showroom-*`, `d6-pending-*`, `d6-bulk-shop-*`, `atelier-test-*`, `competitor-test-*`, `aurivon-test-showroom-*`, `mvp-test-*`.
- **High-Risk Test Behavior Warning:**
  - `tests/notifications/module10-notifications.test.ts:87` executes `await db.notificationOutbox.deleteMany({})`, wiping **all** rows in `notification_outbox`. Automated tests must **never** be pointed at a production or shared staging database.

---

## 5. Frontend, Mock Provider & `localStorage` Audit

### 5.1 Frontend Empty-State Safety (Verified Safe Areas)

- **Homepage (`app/page.tsx:18–32`, `components/marketplace-home-view.tsx`):** `FALLBACK_HOME_PAYLOAD` returns empty arrays (`shops: []`, `featuredProducts: []`, `goldRates: null`, `totalActiveProducts: 0`, `totalActiveShops: 0`) and renders real empty/error states — **no fake products injected**.
- **Search / Discovery / Shop / Product Views:** Query Prisma directly and render empty states or 404 when DB has no listings.
- **Gold Rates (`lib/pricing/gold-rate-service.ts`):** Adapters (`ibja_licensed`, `custom_json`) fail closed when unconfigured/unlicensed (`rates: []`).
- **Checkout (`app/checkout/checkout-view.tsx:1472–1501`):** Does **not** simulate payment success; shows `"Payment Confirmation Pending Gateway Activation"` when live gateway credentials are absent and creates orders in `pending_payment`/`unpaid`.
- **Analytics (`lib/analytics/admin.ts`, `lib/analytics/jeweller.ts`):** Query Prisma directly and return zeroes/empty arrays when DB is empty.
- **Login & Registration Views:** Use real Supabase Auth + SSR actions (`actions/auth.ts`); no quick-login or prefilled test credentials.

### 5.2 Remaining Hardcoded UI Copy, Mock Adapters & Code Cleanup Items (Action Required Before Launch)

| Location | Finding | Impact in Production | Recommended Remediation |
| :--- | :--- | :--- | :--- |
| **`app/account/customer-account-view.tsx`** (L114–120, L167–176, L260–271, L324, L521, L555–557, L652–654, L945) | **CRITICAL:** Legacy Bookings/Disputes/Reviews tab code still stubs `orders=[]`, `shops=[]`, prefills fake customer `"Vandana Deshmukh"` / `"9876511001"` / `"vandana.deshmukh@example.com"`, defaults review target to `"prod-001"`, can crash on `shops[0].id`, and prints: `"Demo quick-fill: Try reference SS-26041 with mobile 9876511001..."` and `"Demo Session Records"`. | Visible demo copy & broken dispute stub on `/customer/bookings` or bookings/disputes/reviews tabs. | Remove legacy Bookings/Disputes/Reviews demo stubs & `"Vandana Deshmukh"` / `SS-26041` copy; route bookings directly to live `CustomerOrdersPanel` / DB-backed actions or explicit "Feature Not Enabled" state. |
| **`app/account/components/customer-orders-panel.tsx`** (L661) | **MEDIUM:** Fallback `{selectedOrder.branchName || "Sitabuldi Flagship"}` inside Showroom Verification Pass modal. | Fabricates a Nagpur branch name if `branchName` is missing on an order. | Fallback cleanly to `{selectedOrder.branchName || "Designated Showroom Counter"}`. |
| **`components/discovery/catalogue-explorer.tsx`** (L430) | **LOW:** Search placeholder cites demo showroom (`"Search e.g. 22K Kolhapuri Saaj, diamond solitaire, SKU, or Batukbhai..."`). | Mentions seeded demo merchant name if that merchant is not onboarded in prod. | Update placeholder to generic examples (`"Search jewellery, purity, SKU, or verified showroom..."`). |
| **`lib/fulfilment/courier/registry.ts`** (L14–17) & **`mock-adapter.ts`** | **HIGH:** `MockCourierAdapter` (`providerId = "mock_courier"`) is registered unconditionally in `ADAPTER_REGISTRY`. Though prod webhook secret throws if unset, `createShipmentAction` / tracking calls can still route to `mock_courier` if passed directly. | Allows fake `MCK-*` AWBs and `"Nagpur Central Logistics Hub"` mock tracking in production code paths. | Gate `mock_courier` registration in `ADAPTER_REGISTRY` strictly behind `process.env.NODE_ENV !== "production"` (preserving test compatibility while blocking prod). |
| **`lib/subscriptions/billing.ts`** (L227) & **`app/api/subscriptions/webhook/route.ts`** (L22) | **MEDIUM:** Default provider `"mock_billing_gateway"` and hardcoded `settlementType: "test_gateway"` on webhook settlements. | Live subscription webhooks without explicit provider tag could label real settlements as `"test_gateway"` / `"mock_billing_gateway"`. | Require explicit configured billing provider ID in `NODE_ENV === "production"` instead of `"mock_billing_gateway"` / `"test_gateway"`. |
| **`lib/payments/service.ts`** (L108) & **`app/api/payments/webhook/route.ts`** (L27) | **LOW/MEDIUM:** Default parameter/fallback `"mock_gateway"`. | Mislabels payment intent/webhook provider if omitted. | Require configured live payment provider in `NODE_ENV === "production"`. |
| **`lib/notifications/service.ts`** (L326, L566, L587) | **LOW:** Inserts `"mock_adapter"` into `NotificationOutbox.provider` when `providerName` is `null` (e.g., `provider_unavailable`). | Misleading `"mock_adapter"` audit label in prod outbox table. | Store `"none"` or `null` / `"provider_unavailable"` when no email provider is configured instead of `"mock_adapter"`. |
| **`lib/supabase/middleware.ts`** (L23–24) | **LOW/MEDIUM:** Falls back `NEXT_PUBLIC_SUPABASE_URL` / `ANON_KEY` to localhost/`.dummy` JWT without `NODE_ENV` guard (unlike `client.ts`/`server.ts`). | Masks misconfigured production env vars in edge/middleware instead of failing fast. | Fail explicitly in `NODE_ENV === "production"` when Supabase URL/anon key are missing. |
| **`lib/seed.ts`**, **`lib/auth.ts`**, **`lib/pricing.ts`** | **MEDIUM (Hygiene):** Dead legacy files with hardcoded demo shops, fake ratings/reviews, Nagpur rates, and plaintext admin password `adminsecure123`. | Security scanner noise / accidental future import risk. | Delete `lib/seed.ts`, `lib/auth.ts`, `lib/pricing.ts` (or move test helper fixtures strictly inside `tests/` and update `scripts/verify-*.mjs`). |
| **`app/seller/seller-dashboard-view.tsx`** (L1654–1686) | **INFO (Acceptable UX):** CSV download helper includes 2 illustrative Nagpur example rows (`AUR-NGP-101`, `AUR-NGP-102`). | Low (only inside explicit "Download CSV Template" seller export). | Keep or note clearly as `#EXAMPLE-SKU` in template instructions. |

### 5.3 `localStorage` Audit

No `sessionStorage` keys exist anywhere in the codebase, and **no `localStorage` keys inject fake products, fake orders, or demo seeds**. All active keys hold strictly client UI/guest session state:
- `aurivon-cart-v1`, `swarnasetu-compare-ids-v1`, `swarnasetu-guest-wishlist-v1`, `swarnasetu-recently-viewed-v1` (in `components/demo-store.tsx` + `lib/catalogue/formatters.ts` — recommendation: optionally rename `DemoStoreProvider` / `useDemoStore` file/symbols to `StorefrontCartProvider` in post-audit cleanup for clarity; guest wishlist/recent automatically clear & merge on login/logout).
- `aurivon-cookie-consent-v1` (`lib/consent/cookie-consent.ts`), `aurivon-analytics-sid-v1` (`lib/analytics/client.ts`), `aurivon-theme` (`app/layout.tsx`, `components/theme-toggle.tsx`).
- Legacy migration cleanup keys (`swarnasetu-ui-prefs-v1`, `swarnasetu_recently_viewed_v1`, `swarnasetu-theme`).

---

## 6. Production Seed Separation Strategy

Currently `npm run db:seed` (`prisma/seed.ts`) combines essential reference bootstrap and development demo data in a single unguarded script. Before production deployment:

1. **Split Into Strictly Isolated Entrypoints:**
   - **Production Bootstrap (`prisma/seed.production.ts` -> lines 31–978 equivalents only):**
     - Idempotently upserts **only Class C records**: `platform_permissions`, `platform_role_permissions`, `shop_permissions`, `portal_maintenance_states`, 3-level `categories`, `attribute_definitions`, `attribute_options`, `category_attributes`, baseline `platform_settings`, and verifies `subscription_plans` (already migration-seeded).
     - Never inserts `shops`, `shop_branches`, `products`, `product_inventory`, `inventory_movements`, `enquiries`, `profiles`, or `auth.users`.
   - **Development Demo Seed (`prisma/seed.dev.ts`):**
     - Holds sample showrooms, demo SKUs, sample inventory, and sample enquiry (`ENQ-SEED-000001`).
     - Must **abort immediately (exit 1)** if:
       - `process.env.NODE_ENV === "production"`, OR
       - `process.env.AURIVON_ENV === "production"` / `VERCEL_ENV === "production"`, OR
       - `process.env.ALLOW_DEMO_SEED !== "true"`, OR
       - `DATABASE_URL` does not match an explicit local/dev host allowlist unless overridden cleanly in isolated staging.
   - **Test Fixtures (`tests/**`):**
     - Keep ephemeral DB test creation strictly inside `tests/` with `VITEST` + dev-host guard so accidental test runs against production `DATABASE_URL` fail closed.
2. **Disable Supabase Auto Demo Seed Path:**
   - Remove or keep `supabase/config.toml` `[db.seed]` disabled (`enabled = false`) for non-local environments, and ensure CI/CD build/deploy pipelines never invoke `prisma db seed` unless running the **production-only bootstrap** (`seed.production.ts`).

---

## 7. Records Requiring Explicit Founder Confirmation (**Class D**)

Before any cleanup script is executed, the founder must confirm disposition for:

1. **Seeded Heritage Showrooms (`batukbhai-sons`, `rokde-jewellers`):** Confirm whether these are strictly illustrative placeholders to delete (alongside `sarafa-ateliers` and all 4 SKUs `BJS-SAAJ-001`, `BJS-RNG-002`, `ROK-MNG-003`, `ROK-BNG-004`) before real jeweller onboarding, or if any real merchant owns those slugs.
2. **Existing `auth.users` & `profiles` Accounts:** Review the live output of Query #2 (Section 10) to separate your genuine founder/admin/customer/seller accounts (**Class B**) from QA/test accounts (**Class A**).
3. **`analytics_events` History:** Confirm whether to purge all pre-launch developer/QA clickstream events so launch dashboards start at zero.
4. **Manual `gold_rate_records`:** Confirm whether any entered bullion rates are test values vs current operational benchmark rates.
5. **Test Privacy / Grievance `audit_logs` Entries:** Confirm which test `privacy_data_request` / `grievance_ticket` / `onboarding` test audit rows (if any) belong solely to QA testing rather than compliance records.

---

## 8. Foreign-Key & Trigger Dependency Graph + Recommended Cleanup Order

### 8.1 Critical Database Traps (Triggers & `ON DELETE RESTRICT`)

Running top-level `DELETE FROM shops` or `DELETE FROM products` will fail due to:
1. **Append-only `BEFORE UPDATE OR DELETE` immutability triggers:**
   - `trg_audit_logs_no_update` on `public.audit_logs`
   - `trg_inventory_movements_immutable` on `public.inventory_movements`
   - `trg_order_status_history_no_update` on `public.order_status_history`
   - `trg_quotations_immutable` on `public.quotations`
2. **Governance / invariant triggers:**
   - `trg_shop_branches_enforce_invariants` on `public.shop_branches` (blocks branch delete if orders/inventory reference it or if deactivating last active branch of an active showroom)
   - `trg_shop_memberships_enforce_invariants` on `public.shop_memberships` (blocks removing last active owner)
   - `trg_profiles_protect_account_status` / `trg_prevent_client_shop_status_tampering`
3. **`ON DELETE RESTRICT` Foreign Keys:**
   - `audit_logs.actor_id -> profiles`, `audit_logs.shop_id -> shops`
   - `inventory_movements -> products, product_inventory, shop_branches`
   - `orders / payments / refunds / cancellations / disputes / shipments / customer_addresses -> orders, payments, shops, profiles, shop_branches`
   - `subscription_invoices / subscription_payments / subscription_adjustments -> shop_subscriptions, subscription_plans, shops, profiles`
   - `product_price_snapshots / quotations -> gold_rate_records`
   - `admin_broadcasts -> profiles`

### 8.2 Safe Child-to-Parent Cleanup Execution Sequence (For Post-Approval Stage Only)

When executing cleanup after founder sign-off and verified backup:

1. **Identify target scope explicitly** via read-only IDs (`@target_shop_ids`, `@target_product_ids`, `@target_user_ids`, `@target_order_ids`). **Never run un-scoped `TRUNCATE` or blanket `DELETE`.**
2. **Open a single explicit `BEGIN ... COMMIT` DBA maintenance transaction** (verify row counts before `COMMIT`; `ROLLBACK` immediately on any mismatch).
3. **Leaf Communication, Engagement & Telemetry Tables:**
   - `shipment_events` -> `shipments` -> `order_delivery_details`
   - `payment_events` -> `order_refund_requests` -> `order_cancellation_requests` -> `order_disputes` -> `payments`
   - `order_items` -> *(if deleting confirmed test orders with audit trail: disable `trg_order_status_history_no_update` within transaction, delete matching `order_status_history`, re-enable trigger immediately)* -> `orders`
   - `quotation_status_history` -> *(disable `trg_quotations_immutable` strictly within transaction for confirmed test quotations if issued, delete rows, re-enable trigger)* -> `quotations`
   - `custom_request_attachments` -> `custom_jewellery_requests`
   - `enquiry_reports` -> `enquiry_internal_notes` -> `enquiry_status_history` -> `enquiries`
   - `analytics_events`, `notification_outbox`, `notifications`, `notification_preferences`, `admin_broadcasts` (test only), `customer_wishlist_items`, `customer_recently_viewed`, `customer_addresses` (test users only)
4. **Catalogue, Inventory & Pricing Children:**
   - `product_price_snapshots`, `product_pricing_profiles`, `product_attribute_values`, `product_images`
   - *(Strictly for confirmed demo products/test stock within transaction: `ALTER TABLE public.inventory_movements DISABLE TRIGGER trg_inventory_movements_immutable;`, delete matching `inventory_movements`, `ALTER TABLE ... ENABLE TRIGGER trg_inventory_movements_immutable;` immediately)*
   - `product_inventory` -> `products`
   - Confirm whether test `gold_rate_records` are no longer referenced before deleting test rate rows.
5. **Subscriptions & Delivery Config:**
   - `subscription_adjustments` -> `subscription_payments` -> `subscription_invoices` -> `subscription_history` -> `shop_subscriptions`
   - `shop_delivery_settings`
6. **Showrooms, Staff & Onboarding:**
   - `shop_kyc_documents` -> `shop_onboarding_applications` -> `shop_invitations` -> `shop_status_history` -> `shop_operating_hours`
   - *(Within transaction if invariant trigger blocks owner removal on a demo shop being removed completely: clean `shop_membership_permissions` -> `shop_memberships` after `shop_branches`)* -> `shop_branches` -> `shops`
7. **Confirmed Test `audit_logs` & Test User Accounts (`profiles` / `auth.users`):**
   - Only if deleting a test `shop` or test `profile` that has `audit_logs` rows (`ON DELETE RESTRICT`): inside transaction temporarily disable `trg_audit_logs_no_update`, delete ONLY confirmed test `audit_logs` referencing target demo IDs, immediately re-enable `trg_audit_logs_no_update`. Never delete genuine audit logs.
   - Delete confirmed test rows in `platform_role_assignments` -> `profiles` -> delete corresponding users from Supabase `auth.users` via Admin Auth API (`supabase.auth.admin.deleteUser`) so Storage/Auth sessions and JWT state are purged cleanly.
8. **Storage Buckets Cleanup:**
   - Remove orphan test files from `public-jewellery-media`, `private-kyc-documents`, and `private-custom-references` matching deleted demo shop/product/user paths. Keep the 3 bucket records and RLS policies intact.

---

## 9. Backup & Recovery Plan (Mandatory Before Controlled Cleanup)

1. **Logical Full & Schema Backup (`pg_dump` custom format):**
   ```bash
   pg_dump --format=custom --no-owner --no-privileges \
     --file="aurivon_pre_cleanup_$(date +%Y%m%d_%H%M%S).dump" \
     "$DIRECT_URL"
   ```
   *(Capture both `public` and `auth` schemas or trigger a verified Supabase Point-in-Time / Manual Snapshot in the Supabase Dashboard prior to any cleanup.)*
2. **Pre-Cleanup Target Row Export (Fast Rollback Safety):**
   - Before deleting confirmed demo rows, export targeted rows (`shops`, `products`, `orders`, `profiles`, `audit_logs`) to an encrypted local JSON/SQL artifact so selective restore does not require a full cluster restore.
3. **Backup Integrity Verification:**
   - Restore the `.dump` file into a temporary scratch/staging Postgres database (`pg_restore --clean --if-exists -d "$SCRATCH_DB" ...`) and verify row counts + migration ledger match before touching target DB.
4. **Storage Object Manifest:**
   - List and archive any storage object metadata paths before deleting test uploads from Supabase Storage buckets.
5. **Recovery Drill:**
   - Maintain transaction discipline (`BEGIN`, inspect `RETURNING` counts, verify `/api/health`, `/`, `/search`, and admin KPIs; `ROLLBACK` immediately on any unexpected row count or constraint error).

---

## 10. Read-Only SQL Inspection Queries (Run Once Target PostgreSQL Is Online)

Execute these read-only queries against staging/production PostgreSQL (zero mutations) to gather live counts and inspect **Class D** records for founder sign-off:

```sql
-- 1. Table-by-table live row counts across all public tables
SELECT schemaname, relname AS table_name, n_live_tup AS estimated_rows
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY relname;

-- 2. Inspect auth.users & public.profiles + platform admin roles
SELECT u.id, u.email, u.created_at, p.display_name, p.account_status,
       COALESCE(array_agg(pra.role_code) FILTER (WHERE pra.revoked_at IS NULL), '{}') AS admin_roles
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
LEFT JOIN public.platform_role_assignments pra ON pra.user_id = u.id
GROUP BY u.id, u.email, u.created_at, p.display_name, p.account_status
ORDER BY u.created_at ASC;

-- 3. Inspect all shops, seeded flags, branches & product counts
SELECT s.id, s.slug, s.display_name, s.contact_email, s.verification_status, s.selling_status, s.created_at,
       COUNT(DISTINCT p.id) AS product_count,
       COUNT(DISTINCT b.id) AS branch_count
FROM public.shops s
LEFT JOIN public.products p ON p.shop_id = s.id
LEFT JOIN public.shop_branches b ON b.shop_id = s.id
GROUP BY s.id
ORDER BY s.created_at ASC;

-- 4. Inspect all products & SEED inventory movements
SELECT p.id, p.sku, p.slug, p.title, p.status, s.slug AS shop_slug,
       EXISTS (SELECT 1 FROM public.inventory_movements im WHERE im.product_id = p.id AND im.reference_code LIKE 'SEED-%') AS has_seed_movement
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
ORDER BY p.created_at ASC;

-- 5. Inspect enquiries, orders, payments, quotations, and pre-launch analytics counts
SELECT 'enquiries' AS tbl, COUNT(*) FROM public.enquiries
UNION ALL SELECT 'quotations', COUNT(*) FROM public.quotations
UNION ALL SELECT 'orders', COUNT(*) FROM public.orders
UNION ALL SELECT 'payments', COUNT(*) FROM public.payments
UNION ALL SELECT 'shipments', COUNT(*) FROM public.shipments
UNION ALL SELECT 'shop_subscriptions', COUNT(*) FROM public.shop_subscriptions
UNION ALL SELECT 'analytics_events', COUNT(*) FROM public.analytics_events
UNION ALL SELECT 'audit_logs', COUNT(*) FROM public.audit_logs;
```

---

## 11. Next Steps (Awaiting Founder Approval)

Per the approved launch sequence, **no data deletion or code modification has been executed**. Once you review this report and confirm:
1. Whether to clean all **Class A** seeded data (`batukbhai-sons`, `rokde-jewellers`, `sarafa-ateliers`, 4 demo SKUs, `ENQ-SEED-000001`, `@example.com` / `@aurivon.test` test records, pre-launch `analytics_events`), and clarify any **Class D** accounts/showrooms you wish to retain.
2. Approval to refactor `prisma/seed.ts` into `seed.production.ts` + guarded `seed.dev.ts`, guard `mock_courier` / billing/payment fallbacks in production, clean `app/account/customer-account-view.tsx` demo copy/stubs, and remove dead `lib/seed.ts` / `lib/auth.ts` / `lib/pricing.ts`.
3. Confirm database backup completion before running the controlled cleanup transaction.
