# AURIVON — PRODUCTION READINESS CHECKLIST
**Version:** 1.2.0  
**Brand Identity:** AURIVON High-Value Multi-Vendor Jewellery Marketplace  
**Scope:** Operational Readiness, Infrastructure, Security, Scalability, SEO & Analytics  
**Last Verified:** December 2, 2026 (Pre-Launch Readiness Audit & Modules A–D Hardening; build & unit suites verified offline with local Postgres stopped)  

---

## 1. Security & Access Control
- [x] **PostgreSQL Row-Level Security (RLS)**: Enforced with `FORCE ROW LEVEL SECURITY` across all sensitive tables.
- [x] **Profile PII Protection**: Strict RLS policy `profiles_select_strict` limits direct queries to `auth.uid() = id OR is_platform_admin()`. Direct peer showroom queries return 0 rows via PostgREST. Team roster displays safe projections (`fullName`, `role`, `status`) strictly via server actions with phone number redaction.
- [x] **Rogue Shop Creation Prevention**: Revoked `INSERT` privilege on `public.shops` from `anon` and `authenticated`. All showroom registrations strictly routed through verified `initializeJewellerOnboardingAction` with service-role transaction boundary.
- [x] **Stale JWT & Suspension Guard**: Real-time account status checks in `is_active_profile()` (DB) and `hasActiveAccount()` (Server Actions) immediately revoke access upon administrative suspension, invalidating unexpired client tokens.
- [x] **Table Grants Hardened**: Revoked `TRUNCATE, DELETE, UPDATE` privileges from `anon` and `authenticated` on sensitive tables (`audit_logs`, `orders`, `payments`, `profiles`, `shops`, `subscription_payments`).
- [x] **Function Search Paths**: Explicit `SET search_path = public, pg_temp;` configured on all security definer functions to prevent search path hijacking.
- [x] **Client Insert Guards**: Trigger `trg_orders_client_insert_guard` actively prevents forged order statuses from direct client submissions.
- [x] **Showroom Self-Verification Guard**: Trigger `trg_prevent_client_shop_status_tampering` prevents unauthorized verification or governance modification.
- [x] **Audit Log Immutability & Foreign Key Safety**: Trigger `trg_audit_logs_no_update` enforces strictly append-only audit trail; foreign keys (`actor_id`, `shop_id`) utilize `ON DELETE RESTRICT` ensuring cascading deletes never attempt invalid updates on immutable audit records.
- [x] **Webhook Cryptography**: Raw body HMAC-SHA256 signature verification implemented with constant-time `crypto.timingSafeEqual`.
- [x] **Webhook Replay Protection**: Unique `eventId` deduplication via database unique constraints on `payment_events`.
- [x] **Media Validation**: Magic bytes validation (JPEG, PNG, WebP), SVG rejection to prevent Stored XSS, traversal rejection, and tenant namespace isolation.
- [x] **CSV Formula Injection Mitigation**: `sanitizeCsvCell` prepends single quotes (`'`) to formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`).
- [x] **Rate Limiting**: Sliding-window rate limiter active on public analytics endpoints and sensitive actions.
- [x] **Defensive HTTP Headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security`, `Permissions-Policy` applied via Next.js middleware.

---

## 2. Database & Data Integrity
- [x] **Migration Ledger Reconciliation**: All 18 database migrations tracked and verified in `supabase_migrations.schema_migrations` matching disk files one-to-one with zero unapplied or orphaned entries.
- [x] **Schema Integrity**: All 60 public tables verified against Prisma schema and PostgreSQL system catalogs.
- [x] **Indexes for High-Frequency Queries**: Added composite indexes for audit logs, inventory movements, customer wishlist, order items, and notifications.
- [x] **Inventory Integrity**: `quantity_available` computed column (`quantity_on_hand - quantity_reserved`) enforced at the database schema level.
- [x] **Idempotency Constraints**: Unique constraints on `orders.idempotency_key`, `payments.idempotency_key`, and `notifications.idempotency_key`.
- [x] **Subscription Entitlements**: Enforced listing limits, staff limits, and multi-branch quotas in service layer; unapproved plans remain in `draft` status.

---

## 3. Reliability, Observability & Rate Limiting Architecture
- [x] **Platform Health Endpoint**: `/api/health` probes database liveness (`SELECT 1`), latency, and process uptime with cache-control `no-store`.
- [x] **Request Correlation**: Correlation IDs (`x-request-id`) generated and propagated across all requests and structured log contexts.
- [x] **Structured Logging**: Centralized JSON logger (`lib/logger.ts`) formatting timestamps, levels, and contextual metadata.
- [x] **Fail-Closed Error Handling**: Centralized error hierarchy with user-friendly sanitized error responses; zero stack trace leakage to clients.
- [x] **Bounded Pagination**: `clampPaginationParams` enforces strict upper limits (`MAX_PAGE_SIZE = 100`) to prevent memory exhaustion.
- [x] **Multi-Pod Rate Limiting Architecture**:
  - *Current Deployment (Single Node / Staging)*: Fast in-memory sliding window limiter in `lib/rate-limiter.ts`.
  - *Production Multi-Replica Topology*: When horizontally scaled across multiple pods behind an Application Load Balancer, configure Redis adapter via `REDIS_RATE_LIMIT_URL` (Upstash / ElastiCache) using the pluggable `RateLimiter` interface to share rate-limit state across nodes.

---

## 4. Environment & Secrets Management
- [x] **Zero Hardcoded Secrets**: Secrets (`DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PAYMENT_WEBHOOK_SECRET`, `MOCK_COURIER_WEBHOOK_SECRET`) loaded exclusively via environment variables.
- [x] **Environment Validation**: `lib/env.server.ts` validates required server environment variables during application startup.
- [x] **Brand Consistency**: Exclusively **AURIVON** brand identity across all UI, emails, notifications, and metadata. Zero legacy project naming.

---

## 5. Fulfilment & Logistics Operations (Module 09 & Module 09B)
- [x] **Dual Fulfilment Paradigm**: Simultaneous support for showroom collection (Shop & Collect) and insured home delivery (Shop & Deliver) without conflict.
- [x] **Product Eligibility Safeguard**: Backward-compatible catalogue defaults (`collect_only`) preventing legacy showroom jewellery from being accidentally dispatched.
- [x] **Address Privacy & Snapshot Immutability**: Customer delivery addresses protected by strict tenant RLS. Order destination snapshots in `order_delivery_details` are immutable and permanent.
- [x] **Zero-Fabrication Shipping Engine**: Delivery checkout halted when rates are unconfigured or destinations are unserviceable; zero fictitious freight calculations.
- [x] **Courier Webhook Cryptography**: Inbound webhook verification at `/api/fulfilment/webhook/[provider]` with HMAC-SHA256 signature checking and composite unique constraint replay protection.
- [x] **Inventory Movement Parity**: Identical double-spend protection across both collection and delivery; permanent stock deduction strictly upon physical passcode verification.
- [x] **Bulk Catalogue Onboarding & Hybrid Purchase Architecture (`docs/catalogue/`)**: Multi-shop CSV/XLSX import with batched commits (`25` rows/batch), PKZIP SKU photo matching with traversal/CRC32/magic-byte validation, downloadable failed-row CSV report, draft-first bulk publishing, consistent `Buy Now` / `Add to Cart` / `Request Quotation` CTAs, seller-configurable `purchaseMode` (`direct_buy`, `quote_only`, `both`), and fail-closed production checkout guard when live payment gateway keys (`PAYMENT_PROVIDER_KEY` / `PAYMENT_PROVIDER_SECRET`) are absent.
- [ ] **Founder Commercial Decisions (Pre-Launch Action)**: Formal founder sign-off on 12 commercial logistics policies documented in `docs/fulfilment/DELIVERY_BUSINESS_DECISIONS.md` (3PL carrier contracts, transit insurance, liability allocation, return policy).

---

## 6. SEO & Search Engine Discovery (Pre-Launch Module A)
- [x] **Canonical Origin & Brand Config**: Default production canonical origin set to `https://aurivon.in` in `lib/seo/config.ts`; AURIVON brand copy aligned across account/legal views.
- [x] **Dynamic XML Sitemap (`app/sitemap.ts`, `lib/seo/sitemap.ts`)**: Excludes unpublished/suspended/moderated entities and private routes; capped at `45000` entries; DB-populated output requires live PostgreSQL verification.
- [x] **Crawl Boundaries (`app/robots.ts`, `middleware.ts`, `app/checkout/page.tsx`)**: Disallows private customer/seller/admin/checkout/auth/API routes and emits `X-Robots-Tag: noindex, nofollow`.
- [x] **Icons & Social Preview Fallbacks**: Valid raster/ICO files created in `public/` (`favicon.ico`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `og-aurivon.png`) with manifest + metadata fallbacks.
- [x] **Branded 404 Page (`app/not-found.tsx`)**: Branded AURIVON 404 with `noindex`, catalogue search, and curated category links.
- [ ] **Search Console Submission (Post-Deploy)**: Submit `https://aurivon.in/sitemap.xml` and verify live structured data in Google Rich Results Test.

---

## 7. Security Headers, Secret Hygiene, Legal Compliance & Anti-Spam (Pre-Launch Module B)
- [x] **CSP, Security Headers & Canonical Redirects**: Strict CSP, `X-Frame-Options: DENY`, `nosniff`, and non-localhost-gated HSTS + `308` HTTP/`www.` -> `https://aurivon.in` redirects implemented in `lib/security/headers.ts` and `middleware.ts`.
- [x] **Secret Fallback Removal**: Removed static production secret fallbacks across subscription renewals, payment webhook verification, and courier mock adapter; `.next/static` bundle verified clean of server secrets.
- [x] **DPDP-Ready Cookie Consent (`components/legal/cookie-consent.tsx`)**: Essential vs non-preselected Analytics & Marketing controls, persistent preference storage (`lib/consent/cookie-consent.ts`), reversible via Footer and `/legal/privacy`.
- [x] **Privacy & Grievance Forms (`actions/legal.ts`, `app/legal/privacy/`, `app/legal/grievance/`)**: DB-backed audit log persistence (`AuditLog`) with validation, honeypot, rate limiting, and optional Turnstile hook.
- [x] **Form Anti-Spam Hardening**: Honeypot (`website`) + rate limiting wired across customer/seller registration, enquiries, custom requests, and legal intake forms (`lib/security/anti-spam.ts`).
- [ ] **Founder Legal & Entity Sign-Off**: Replace all `[Founder Review Required]` / `[Founder Decision Required]` markers in `app/legal/*` and complete qualified Indian legal counsel review before launch.
- [ ] **Distributed Rate Limiter & Turnstile Keys (Production)**: Provision Upstash Redis (`Founder Decision #12`) and optionally `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`.

---

## 8. Performance, Theme, Accessibility & Responsive Design (Pre-Launch Module C)
- [x] **Next.js Font Optimization (`app/layout.tsx`)**: Configured `Plus_Jakarta_Sans`, `Cormorant_Garamond`, and `Cinzel` via `next/font/google` with `display: "swap"`.
- [x] **Image Format & Component Optimization (`next.config.ts`, `components/ui/jewellery-image.tsx`)**: Enabled AVIF/WebP negotiation and `next/image` wrappers on hero, product cards, and PDP primary view.
- [x] **Light / Dark Theme & WCAG Contrast (`components/theme-toggle.tsx`, `app/globals.css`)**: Zero-flash theme bootstrap (`aurivon-theme` -> `swarnasetu-theme` -> OS preference), header/dashboard toggles, dark-mode notification bell, and WCAG AA CTA/muted contrast tokens.
- [x] **Responsive Layouts & Keyboard Focus**: Responsive checkout, PDP action row, account split layout, 4-column footer, mobile drawer backdrops, and `:focus-visible` styles implemented.
- [ ] **Live Lighthouse & Multi-Device QA (Post-Deploy)**: Run Lighthouse (Performance, A11y, Best Practices, SEO) and real-device mobile QA on staged/production deployment.

---

## 9. Analytics, Acquisition & Conversion Tracking (Pre-Launch Module D)
- [x] **Client/Server Event Trust Split (`lib/analytics/events.ts`, `app/api/analytics/track/route.ts`, `actions/analytics.ts`)**: Enforced `CLIENT_TRACKABLE_ANALYTICS_EVENTS` allowlist, session-bound `userId`, PII scrubbing, view deduplication (`30s`/`5m`), and consent gating.
- [x] **End-to-End Funnel & Attribution Tracking**: Wired client views/search/cart/checkout and server enquiry/quotation/order/payment/registration/publishing conversion events plus referrer/UTM/device attribution.
- [x] **Truthful Seller & Admin Analytics (`lib/analytics/jeweller.ts`, `lib/analytics/admin.ts`)**: Distinguished Created Orders, Confirmed Orders, Verified Payments, Completed Fulfilment, and Quotations; fixed `plansDistribution[].totalCollected` calculation.
- [ ] **Production Telemetry Keys**: Set `NEXT_PUBLIC_GA_MEASUREMENT_ID` in production env if consent-gated GA4 reporting is desired alongside native Module 12 Postgres analytics.

For granular module-by-module classifications and verification details, see [`docs/operations/PRE_LAUNCH_READINESS_AUDIT.md`](./PRE_LAUNCH_READINESS_AUDIT.md).
