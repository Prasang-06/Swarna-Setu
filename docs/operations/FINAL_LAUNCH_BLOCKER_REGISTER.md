# AURIVON — Final Launch Blocker Register

**Updated:** 2026-12-05  
**Target Public Launch:** 15 December 2026  
**Overall Launch Verdict:** `NOT READY — CRITICAL BLOCKERS REMAIN`  
**Local Codebase & Test Verdict:** All **43** Vitest suites (**479 passed | 3 skipped, 0 failed**), `tsc --noEmit`, `eslint .`, and `next build --webpack` pass cleanly after all fixes. Remaining blockers are exclusively **production external configuration, migration execution, provisioning, and live provider integrations** requiring manual action outside the sandbox.

---

## 1. CRITICAL Blockers (Launch / Onboarding Stoppers)

| ID | Blocker | Current Evidence & Status | Owner / Next Action |
| --- | --- | --- | --- |
| **BLK-CRIT-01** | **Vercel Production Supabase Env Vars & Fresh Build Missing** | Production site still displays `"Sign-in is not yet connected for this deployment."` Code fallbacks & fail-closed checks are fixed in `lib/supabase/*`, `lib/db.ts`, and `lib/env.server.ts`, **but** hosted Vercel Production env vars (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DATABASE_URL`, `DIRECT_URL`, `APP_URL`, `NEXT_PUBLIC_APP_URL`) must be verified/set in Production scope and rebuilt without cache. | Engineering (Vercel Dashboard) |
| **BLK-CRIT-02** | **Custom Domain (`aurivon.in`) Vercel Project Routing** | Ensure `aurivon.in` and `www.aurivon.in` DNS and Vercel Domain bindings route to the live Next.js project (`04-development/Swarna-Setu`) rather than any separate static landing page. | Founder / DNS Admin |
| **BLK-CRIT-03** | **Hosted Supabase Pending Migrations (Through `20261205000001`)** | Verified cleanly on local `supabase_db_Swarna-Setu` (21/21 migrations). Must be applied to hosted production Supabase via `DIRECT_URL` after snapshot (`20261204000001` & `20261205000001` critical for founder RBAC & 26 analytics events). | Engineering (Supabase SQL / CLI) |
| **BLK-CRIT-04** | **Live Payment Gateway & Webhook Secrets Unprovisioned** | `createPaymentIntent()` in `lib/payments/service.ts` now fails closed in `NODE_ENV === "production"` when `provider === "mock_gateway"` or live keys are missing. Paid Direct Buy / Subscription checkouts cannot run in prod until real merchant credentials (`PAYMENT_PROVIDER_KEY`, `PAYMENT_PROVIDER_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `BILLING_WEBHOOK_SECRET`) are configured. | Founders / Finance |
| **BLK-CRIT-05** | **5 Leadership Executive Accounts / Emails Missing** | Only `prasangborkute12@gmail.com` (`founder_cto`) has a verified email & admin assignment in local DB. **Arya Gurav (CEO), Arya Pathrabe (CSO), Vinit Bandre (CFO), Harsh Lokhande (CMO), Vedant Gaykwad (COO)** lack confirmed emails, hosted `auth.users` accounts, and production `platform_role_assignments`. | Founders / CTO |

---

## 2. HIGH Blockers (Operational / Public Launch Readiness)

| ID | Blocker | Current Evidence & Status | Owner / Next Action |
| --- | --- | --- | --- |
| **BLK-HIGH-01** | **Hosted Supabase Google OAuth & Redirect URLs** | Must configure Site URL (`https://aurivon.in`), Redirect URL (`https://aurivon.in/auth/callback`), and Google Cloud OAuth credentials in hosted Supabase and execute live browser OAuth verification across all 3 portals. | Engineering |
| **BLK-HIGH-02** | **Transactional Email Provider & Outbox Cron** | Staff invitations & outbox notifications honestly return `provider_unavailable` without an email provider; `/api/notifications/process-outbox` requires `CRON_SECRET` in production. | Engineering |
| **BLK-HIGH-03** | **Private Storage Buckets Provisioned in Hosted Supabase** | Confirm `product-images`, `product-videos`, `private-kyc-documents`, and engagement attachments buckets exist privately (`public: false`) in hosted Supabase Storage. | Engineering |
| **BLK-HIGH-04** | **Hosted Database PITR Backups & Uptime Alerts** | Enable daily backups / PITR in hosted Supabase and uptime checks on `https://aurivon.in/api/health`. | Engineering / Ops |

---

## 3. MEDIUM & LOW Items (Non-Blocking / Policy Governance)

| ID | Severity | Item | Status / Note |
| --- | --- | --- | --- |
| **BLK-MED-01** | `MEDIUM` | **Courier Partner Webhook Secret (`COURIER_WEBHOOK_SECRET`)** | Required before activating non-`manual_dispatch` courier partners. |
| **BLK-MED-02** | `MEDIUM` | **Platform Policy Finalization (`platform_settings`)** | Several policy JSON entries (`catalogue.inventory_policy`, `onboarding.kyc_policy`, `pricing.policy`) still retain `pending_decision_*` / `pending_founder_approval` flags in local DB for business sign-off. |
| **BLK-LOW-01** | `LOW` | **Next.js 16 Deprecation Warnings in Build Output** | `middleware` convention deprecation notice ("use `proxy`") and `outputFileTracingRoot` lockfile workspace hint during `next build --webpack`; build succeeds cleanly (`exit code 0`), safe to modernize post-launch. |
| **BLK-LOW-02** | `LOW` | **3 Pre-Existing Skipped Tests in `foundation.test.ts`** | Legacy `describe.skip("2. Strict Exclusions Invariant...")` superseded by Modules 05B–09; safe to archive cleanly post-launch. |

---

## 4. ALREADY RESOLVED — VERIFIED (Code & Local Development DB)

| ID | Issue Previously Flagged | Resolution Applied & Verified |
| --- | --- | --- |
| **RES-01** | `DATABASE_URL` absent in Vercel when `POSTGRES_URL` exists | Added runtime fallback `DATABASE_URL -> POSTGRES_PRISMA_URL -> POSTGRES_URL` in [lib/db.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/db.ts) + optional env schema validation in [lib/env.server.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/env.server.ts); tested in `tests/security/master-blocker-fixes.test.ts`. |
| **RES-02** | Supabase publishable/server env key inconsistency & prod localhost fallback | Added static browser publishable fallback + server env fallbacks across `lib/supabase/{config,client,server,middleware,admin}.ts`; removed production `127.0.0.1:54321` default; verified in `tests/auth/session.test.ts` (23/23). |
| **RES-03** | Analytics check constraint rejecting conversion events (`23514`) & session call crash | Expanded `chk_analytics_event_name` to all 26 events in `20261205000001_master_blocker_reconciliation.sql`; wrapped `Promise.resolve(getCurrentSession())` in `actions/analytics.ts`; verified in `tests/analytics/module12-analytics.test.ts` (15/15). |
| **RES-04** | Migration ledger blank `name` rows & test count mismatch | Reconciled `supabase_migrations.schema_migrations` (`21/21` rows clean) and updated `Point 24` in `tests/security/module13-security-hardening.test.ts` (25/25). |
| **RES-05** | CSO (`strategy_admin`) & CMO (`marketing_admin`) permissions + `VALID_ADMIN_ROLES` | Seeded permissions in `20261205000001_master_blocker_reconciliation.sql`; added `"platform_admin"`, `"strategy_admin"`, `"marketing_admin"` in [lib/auth/guards.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/auth/guards.ts); verified in `tests/security/master-blocker-fixes.test.ts`. |
| **RES-06** | Google OAuth overwriting existing profile fields / mutating suspended accounts | Reordered lookup before update in [app/auth/callback/route.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/auth/callback/route.ts) & [lib/auth/session.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/auth/session.ts); suspended accounts rejected before writes and custom avatar/displayName preserved. |
| **RES-07** | Production mock payment intent bypass risk | Added explicit production fail-closed guard in `createPaymentIntent()` ([lib/payments/service.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/payments/service.ts)); verified alongside webhook HMAC & billing guards. |
| **RES-08** | Direct Buy E2E & SEO route test failures (`direct-buy.test.ts`, `seo-routes-e2e.test.ts`) | Fixed pathname-anchored SEO regex (10/10 passed) and repaired live-DB Direct Buy test fixtures/state progression (18/18 passed). |
| **RES-09** | Schema, RLS, `SECURITY DEFINER`, Orphan FK & Data Integrity Audit | Directly verified 64/64 tables, 64/64 forced RLS, 14/14 pinned `search_path`, 0 duplicate emails, 0 broken FKs in `supabase_db_Swarna-Setu`. |
