# AURIVON — Production Manual Actions Required Before Onboarding & Launch

**Status:** External production actions below were intentionally **not** executed during this local blocker-resolution task (no production secrets, hosted DB writes, live Vercel changes, or DNS edits were performed).  
**Priority:** Must be completed by engineering / founders **before** opening production vendor onboarding or launching `https://aurivon.in`.

---

## Category A — Vercel Project, Environment Variables & Build Redeploy

Why this matters: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are inlined into client JS at **build time** by Next.js, and production deployments still serve `"Sign-in is not yet connected for this deployment."` until rebuilt with non-empty **Production**-scoped values from the active Git root directory (`04-development/Swarna-Setu`).

1. **Verify Vercel Project Root Directory & Git Branch:**
   - Confirm the Vercel project builds from `04-development/Swarna-Setu` (where `package.json`, `next.config.ts`, and `prisma/schema.prisma` reside) on the deployed release branch.
2. **Audit Required Environment Variables (Scoped to `Production`):**
   - `NEXT_PUBLIC_SUPABASE_URL` (hosted Supabase HTTPS URL, e.g. `https://<project-ref>.supabase.co` — never `127.0.0.1`)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (and optionally `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`)
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only, never `NEXT_PUBLIC_`)
   - `DATABASE_URL` (pooled transaction URL for runtime queries — Note: [lib/db.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/db.ts) now falls back to `POSTGRES_PRISMA_URL` / `POSTGRES_URL`, **but Prisma CLI requires `DATABASE_URL` directly**)
   - `DIRECT_URL` (direct/session Postgres URL for Prisma / Supabase DDL migrations)
   - `APP_URL=https://aurivon.in`
   - `NEXT_PUBLIC_APP_URL=https://aurivon.in`
   - `NEXT_PUBLIC_SITE_URL=https://aurivon.in`
   - `CRON_SECRET` (random 32+ byte secret used by `/api/notifications/process-outbox` and `/api/subscriptions/process-renewals`)
   - *(Once live providers are contracted — see Category F)*: `PAYMENT_PROVIDER_KEY`, `PAYMENT_PROVIDER_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `BILLING_WEBHOOK_SECRET`, `COURIER_WEBHOOK_SECRET`, email provider credentials (`RESEND_API_KEY` / SMTP), and optional Turnstile keys.
3. **Trigger Clean Production Rebuild (No Build Cache):**
   - After saving/verifying Production-scoped env vars, trigger **Redeploy without existing Build Cache** so Next.js inlines `NEXT_PUBLIC_*` cleanly into client bundles.
4. **Verify Live Endpoint & Login Connectivity:**
   - Hit `GET https://aurivon.in/api/health` -> expect HTTP `200`.
   - Open `/login`, `/seller/login`, and `/admin/login` -> confirm the missing-Supabase configuration banner is gone.

---

## Category B — Custom Domain (`aurivon.in`) DNS & Routing Verification

1. In Vercel **Project Settings -> Domains**, verify both `aurivon.in` and `www.aurivon.in` are attached to the **active AURIVON Next.js application project** (and **not** pointing to an older separate static landing-page project).
2. Verify apex/subdomain DNS records at the domain registrar match Vercel's active CNAME / A targets and SSL certificates are active.
3. Confirm [lib/seo/config.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/seo/config.ts) (`PRODUCTION_CANONICAL_ORIGIN = "https://aurivon.in"`) and canonical middleware redirects resolve directly to the Next.js app.

---

## Category C — Hosted Production Supabase Database Migrations

Execute the 21 forward-only SQL migrations in exact chronological order using a direct session connection (`DIRECT_URL` / Supabase SQL Editor) **after** taking a pre-migration database snapshot. Full step-by-step instructions and verification SQL are in [PRODUCTION_DATABASE_MIGRATION_PLAN.md](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/docs/operations/PRODUCTION_DATABASE_MIGRATION_PLAN.md).

---

## Category D — Hosted Supabase Auth, Google OAuth & Storage Buckets

1. **Supabase Auth -> URL Configuration:**
   - **Site URL:** `https://aurivon.in`
   - **Additional Redirect URLs:** `https://aurivon.in/auth/callback` (and `https://www.aurivon.in/auth/callback` plus Vercel preview URL pattern if preview OAuth testing is enabled).
2. **Google Cloud Console & Supabase Auth Provider:**
   - Add `https://<project-ref>.supabase.co/auth/v1/callback` to Authorized Redirect URIs in Google Cloud OAuth 2.0 Client.
   - Verify Google Provider Client ID & Secret in hosted Supabase Auth settings (`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_SECRET`).
   - Run manual E2E Google sign-in smoke tests across Customer (`/login`), Seller (`/seller/login`), and Admin (`/admin/login` -> expects denial for non-admin accounts).
3. **Private Storage Buckets:**
   - Confirm hosted Supabase Storage contains private (`public: false`) buckets: `product-images`, `product-videos`, `private-kyc-documents`, and custom design reference attachments bucket, and test authenticated upload + `/api/media/[...path]` & `/api/kyc/[...path]` retrieval.

---

## Category E — 6-Member Founder / Leadership RBAC Provisioning

Local DB audit verified only `prasangborkute12@gmail.com` (`Prasang Borkute`, `founder_cto`) has an admin role assignment (`connectaurivon@gmail.com` exists with no admin role). **Do not invent emails.**

Once the confirmed emails are supplied by leadership and each individual creates/confirms their hosted Supabase Auth account (`auth.users` -> `public.profiles`):

| Member | Title / Authority | Target `role_code` in `platform_role_assignments` | Current Status |
| --- | --- | --- | --- |
| **Prasang Borkute** | Founder / CTO | `founder_cto` (or `super_admin`) | Email observed in dev (`prasangborkute12@gmail.com`); verify/provision UUID in prod |
| **Arya Gurav** | Chief Executive Officer | `ceo_super_admin` | **Awaiting verified email + hosted Supabase Auth sign-up** |
| **Arya Pathrabe** | Chief Strategy Officer | `strategy_admin` | **Awaiting verified email + hosted Supabase Auth sign-up** |
| **Vinit Bandre** | Chief Financial Officer | `finance_admin` | **Awaiting verified email + hosted Supabase Auth sign-up** |
| **Harsh Lokhande** | Chief Marketing Officer | `marketing_admin` | **Awaiting verified email + hosted Supabase Auth sign-up** |
| **Vedant Gaykwad** | Chief Operating Officer | `ops_admin` | **Awaiting verified email + hosted Supabase Auth sign-up** |

After migration `20261205000001_master_blocker_reconciliation.sql` is applied in production (`strategy_admin` & `marketing_admin` permissions seeded), insert active assignments inside an audited transaction matching real `auth.users.id` UUIDs (never assign `super_admin` blindly; revoke any temporary bootstrap accounts if not authorized).

---

## Category F — Live Payments, Webhooks, Transactional Email & Logistics

1. **Live Payment Gateway (CRITICAL for Paid Orders & Subscriptions):**
   - [lib/payments/service.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/payments/service.ts) enforces fail-closed behavior in `NODE_ENV === "production"` — `createPaymentIntent()` throws `ValidationError` while `provider === "mock_gateway"` or `PAYMENT_PROVIDER_KEY`/`PAYMENT_PROVIDER_SECRET` are unset.
   - Configure production payment merchant keys (`PAYMENT_PROVIDER_KEY`, `PAYMENT_PROVIDER_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `BILLING_WEBHOOK_SECRET`), register webhook endpoints (`/api/payments/webhook`, `/api/subscriptions/webhook`), and test signature verification + idempotency.
2. **Transactional Email Provider (HIGH for Team Invites & Notifications):**
   - Team invite & notification services report `provider_unavailable` honestly until a live email provider key is configured. Configure SPF/DKIM/DMARC on `aurivon.in` and live email provider credentials + Vercel cron targeting `/api/notifications/process-outbox` (`Authorization: Bearer $CRON_SECRET`).
3. **Courier & Fulfilment Webhooks (HIGH for Home Delivery):**
   - If third-party courier partners are enabled beyond `manual_dispatch`, set `COURIER_WEBHOOK_SECRET` and register `/api/fulfilment/webhook/[provider]`.
4. **Anti-Spam / Turnstile & Jewellery Compliance Policy Review:**
   - Decide whether to enable Turnstile keys for public forms (`/custom-request`, registration) and finalize `platform_settings` policy rows (`pricing.policy`, `catalogue.inventory_policy`, `onboarding.kyc_policy`) prior to public launch.

---

## Category G — Backups, Monitoring & Operational Runbooks

1. Enable **Point-in-Time Recovery (PITR)** / daily automated backups on hosted Supabase Production Postgres and perform one restore drill to a staging project.
2. Configure uptime monitoring on `https://aurivon.in/api/health` and Vercel log alerts for 5xx spikes, `CONFIGURATION ERROR`, webhook signature failures, and cron failures.
