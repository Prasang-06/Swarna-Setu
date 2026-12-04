# AURIVON — Production Google OAuth Failure Diagnostic & Remediation Report

**Date:** 2026-12-04  
**Observed Failure Symptom:** `https://<deployed-host>/seller/login?error=oauth_failed` displaying `"Google sign in could not be completed. Please try again or use your password."`  
**Audit Scope:** Full Next.js App Router OAuth initiation (`GoogleSignInButton`), PKCE verifier cookies, Supabase Auth (`kvydtfoiemisncqhlpvo.supabase.co`), Google OAuth, Edge Middleware (`middleware.ts`), Callback Handler (`app/auth/callback/route.ts`), Database Synchronization, Live Vercel Endpoints (`https://aurivon.in`, `https://www.aurivon.in`, `https://aurivon-ocackuivh-aurivon1.vercel.app`), and Local Development Environment (`.env.local`).  
**Security Guarantee:** Zero secret keys, authorization codes, tokens, passwords, or raw cookie values were printed or recorded. No database reset, commit, push, merge, or deployment was performed.

---

## 1. Executive Verdict — Root Causes Found Across Layers

Live HTTP probes, JS bundle inspection, headless Chrome OAuth click-tracing, and codebase audits identified **two primary infrastructure/deployment root causes** causing the live production failures and **four contributing application-code/redirect defects** explaining intermittent portal/cross-host failures and opaque error reporting:

| Severity | Failure Source | Layer | Live Evidence / Code Location |
| :--- | :--- | :--- | :--- |
| **P0 (Blocker)** | **`DATABASE_URL` missing on live Vercel deployment + stale pre-`4dd4d80` deployment** | **Vercel Environment & Deployment** | `GET https://aurivon-ocackuivh-aurivon1.vercel.app/api/health` returned **HTTP `503`** (`error: Environment variable not found: DATABASE_URL.`). Callback probe `/auth/callback?error=server_error&portal=seller` redirected to `/seller/login?error=oauth_failed` without `&reason=`, proving the deployed build predates commit `4dd4d80`. |
| **P0 (Blocker)** | **Custom domain `https://aurivon.in` & `https://www.aurivon.in` point to a different static site (`404` on `/auth/callback`, `/seller/login`, `/api/health`)** | **Vercel Domains / DNS Routing** | `GET https://aurivon.in/*` returned Vercel Edge `308 -> https://www.aurivon.in/*`, where `/` served a separate static landing page (`AURIVON \| Find the Piece. Meet the Maker.`, `0` Next.js chunks) and `/auth/callback` / `/seller/login` / `/api/health` returned **Vercel `404 NOT_FOUND`**. |
| **P1 (Intermittent / Loop Risk)** | **`middleware.ts` `www -> apex` `308` redirect conflicts with Vercel's `apex -> www` redirect and can strip PKCE cookies on `/auth/callback`** | **Application Code (`middleware.ts`) + Vercel Domains** | Vercel Edge redirects `aurivon.in -> www.aurivon.in` (`308`), while `middleware.ts` forced `www.aurivon.in -> aurivon.in` (`308`), risking an infinite `308` loop or cross-host loss of host-only `sb-*-code-verifier` and `aurivon_oauth_portal` cookies during OAuth returns. |
| **P1 (Intermittent)** | **Stale `-code-verifier` cookies lingered on failed or redirected callbacks; missing `Secure` flag on portal cookies over HTTPS** | **Application Code (`app/auth/callback/route.ts`, `components/auth/google-sign-in-button.tsx`)** | Failed `exchangeCodeForSession` attempts did not purge `sb-*` / PKCE cookies, successful callbacks copied pre-existing `sb-*` cookies (including `-code-verifier`) without explicit `/` path or `Secure` flags, and `GoogleSignInButton` set `aurivon_oauth_portal` without `; Secure` on HTTPS. |
| **P2 (Config Compatibility)** | **`NEXT_PUBLIC_SITE_URL` ignored by URL resolver** | **Application Code (`lib/seo/config.ts`, `actions/auth.ts`)** | `getSiteUrl()` and `actions/auth.ts` checked `APP_URL || NEXT_PUBLIC_APP_URL` only, ignoring `NEXT_PUBLIC_SITE_URL` if configured in Vercel. |
| **P2 (Diagnostics)** | **Opaque `oauth_failed` UX and missing failure-stage diagnostics** | **Application Code (`app/auth/callback/route.ts`, `lib/supabase/config.ts`)** | `code_exchange` failures did not distinguish missing PKCE verifier cookie (`pkce_verifier_missing`) vs expired/invalid code (`code_exchange`), and DB errors did not separate missing `DATABASE_URL` (`db_config_missing`), unreachable DB (`db_unreachable`), or missing schema tables (`db_migration_missing`). |

---

## 2. Complete End-to-End Flow Trace & Observed Behavior

1. **Client Initiation (`components/auth/google-sign-in-button.tsx`):**
   - Triggered on Customer (`/login`, `/customer/login`), Seller (`/seller/login`), and Admin (`/admin/login`).
   - Verified in headless Chrome on `https://aurivon-ocackuivh-aurivon1.vercel.app` for all three portals:
     - Public client bundle uses hosted `https://kvydtfoiemisncqhlpvo.supabase.co` and its publishable/anon key (NOT `127.0.0.1:54321`).
     - Browser creates PKCE cookies (`sb-kvydtfoiemisncqhlpvo-auth-token-code-verifier`, etc., `SameSite=Lax`) and `aurivon_oauth_portal` (`customer` / `seller` / `admin`) on `aurivon-ocackuivh-aurivon1.vercel.app`.
     - Calls `supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "${origin}/auth/callback" } })` — leaving `?portal=` out of the URL so strict Supabase allowlists do not fall back to Site URL.
2. **Supabase Auth -> Google OAuth -> Supabase Callback:**
   - Verified via live Chrome trace + HTTP authorize checks on `https://kvydtfoiemisncqhlpvo.supabase.co/auth/v1/authorize`:
     - Supabase redirects `HTTP 302` cleanly to `https://accounts.google.com/o/oauth2/v2/auth` with Google OAuth Client ID `680777741455-cdogqa3p1m9nkungg65m3gdp600b9qsr.apps.googleusercontent.com` and `redirect_uri=https://kvydtfoiemisncqhlpvo.supabase.co/auth/v1/callback`.
     - Allowed `redirect_to` URLs `https://aurivon.in/auth/callback`, `https://www.aurivon.in/auth/callback`, `https://aurivon-ocackuivh-aurivon1.vercel.app/auth/callback`, `https://aurivon-ocackuivh-aurivon1.vercel.app/auth/callback?portal=seller`, and `http://localhost:3000/auth/callback` all resolved cleanly to `accounts.google.com`.
     - **Important:** Actual completion from Google consent screen back to `/auth/callback` with a live Google account requires an interactive human Google sign-in; Google credentials and Supabase dashboard secret values cannot be read programmatically without project CLI authentication.
3. **Application Callback (`app/auth/callback/route.ts`):**
   - Calls `supabase.auth.exchangeCodeForSession(code)` -> then executes `db.profile.upsert(...)` and `loadSessionDirectForUser(...)` via Prisma (`DATABASE_URL`).
   - On `https://aurivon-ocackuivh-aurivon1.vercel.app`, any successful Google authentication that returns `?code=...` fails inside `db.profile.upsert(...)` because `DATABASE_URL` is unset in Vercel (`HTTP 503` confirmed on `/api/health`), causing `catch (dbErr)` to redirect to `/seller/login?error=oauth_failed`.
4. **Post-Login Portal Role Resolution (`app/auth/callback/route.ts:229-295`):**
   - **Customer:** Ensures active `public.profiles` row exists (never rejects valid new Google users), validates active account status, redirects to sanitized `returnUrl` or `/customer/account`.
   - **Seller:** Checks `validateSellerAccess(session)`. Existing owners/staff with active membership go to `/seller/dashboard` (or `/seller/onboarding` for `not_submitted`); customers or fresh Google users without active membership are redirected to `/seller/onboarding` -> `/seller/register?oauth=seller` (never auto-promoted to seller and NOT treated as an OAuth failure).
   - **Admin:** Checks `validateAdminAccess(session)` (`platform_role_assignments`). Unauthorized Google accounts are signed out immediately, session cookies purged, and redirected to `/admin/login?error=forbidden` (distinct RBAC rejection, not `oauth_failed`).

---

## 3. Environment Comparison (Without Secrets)

| Setting | Local Development (`.env.local`) | Live Vercel App (`aurivon-ocackuivh-aurivon1.vercel.app`) | Custom Domain (`aurivon.in` / `www.aurivon.in`) | Supabase Auth Project (`kvydtfoiemisncqhlpvo`) |
| :--- | :--- | :--- | :--- | :--- |
| Supabase Project URL | `http://127.0.0.1:54321` (local Docker) | `https://kvydtfoiemisncqhlpvo.supabase.co` *(confirmed in browser chunk)* | Static site (`404` on Next.js routes) | `https://kvydtfoiemisncqhlpvo.supabase.co` |
| Anon / Publishable Key | Present (`length=153`) | Present (`kvydtfoiemisncqhlpvo` client bundle initiates OAuth) | N/A | Required |
| `DATABASE_URL` | `postgresql://127.0.0.1:54322` | **MISSING** (`GET /api/health` returns `503`: `Environment variable not found: DATABASE_URL.`) | N/A | Cloud Postgres Supavisor pooler (`:6543?pgbouncer=true` recommended for Prisma serverless) |
| `NEXT_PUBLIC_APP_URL` / `APP_URL` / `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Must match canonical HTTPS origin | Must match Vercel primary domain (`https://aurivon.in` OR `https://www.aurivon.in`) | Site URL must match canonical domain |
| Google Provider & Client ID | Local secret var present (`len=35`) | Delegated to Supabase Auth | Delegated to Supabase Auth | Google OAuth active (`680777741455-cdogqa3p1m9nkungg65m3gdp600b9qsr.apps.googleusercontent.com`) |

---

## 4. Exact URL Allowlists Required (Do Not Confuse Callbacks)

1. **Google Cloud Console -> Credentials -> OAuth 2.0 Client (`680777741455-...`)**
   - **Authorized JavaScript origins:**
     - `https://kvydtfoiemisncqhlpvo.supabase.co`
     - *(Optional if local/direct SDK calls ever occur)* `https://aurivon.in`
   - **Authorized redirect URIs (MUST point ONLY to Supabase Auth, NOT `/auth/callback`):**
     - `https://kvydtfoiemisncqhlpvo.supabase.co/auth/v1/callback`
2. **Supabase Dashboard -> Authentication -> URL Configuration**
   - **Site URL:** `https://aurivon.in` *(once `aurivon.in` points to this Next.js Vercel project as Primary)*
   - **Redirect URLs (explicit, no broad `*` wildcard):**
     - `https://aurivon.in/auth/callback`
     - `https://www.aurivon.in/auth/callback`
     - `https://aurivon-ocackuivh-aurivon1.vercel.app/auth/callback`
     - `https://aurivon-*-aurivon1.vercel.app/auth/callback` *(scoped Vercel preview pattern for team deployments, if preview OAuth testing is desired)*
     - `http://localhost:3000/auth/callback`

---

## 5. Fixes Applied in Application Code

| File | Summary of Verified Fixes |
| :--- | :--- |
| [middleware.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/middleware.ts) | Excluded `/auth/callback` from `www -> apex` `308` canonicalization when already on HTTPS so PKCE verifier cookies issued on either host are preserved instead of stripped mid-callback (while preserving HTTPS enforcement and `www -> apex` canonicalization on storefront/search pages). |
| [components/auth/google-sign-in-button.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/auth/google-sign-in-button.tsx) | Added `; Secure` cookie flag on HTTPS for `aurivon_oauth_portal` and `aurivon_oauth_return_url` and enforced relative-path check before writing `aurivon_oauth_return_url`. |
| [app/auth/callback/route.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/auth/callback/route.ts) | Added safe structured stage logging (`stage`, `portal`, `requestOrigin`, `pkceVerifierPresent`, `portalIntentPresent`, `prismaCode`, `exchangeErrorCode`, `exchangeErrorStatus`) with zero leaked secrets/codes/tokens; classified `pkce_verifier_missing`, `code_exchange`, `db_config_missing`, `db_unreachable`, `db_migration_missing`, `db_sync`, `config_missing`; prevented forwarding `-code-verifier` cookies onto post-login responses; purged stale `sb-*` cookies on failed exchange/unhandled errors. |
| [lib/supabase/config.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/config.ts) | Added user-facing actionable messages for `pkce_verifier_missing`, `db_config_missing`, `db_unreachable`, and `db_migration_missing` in `OAUTH_FAILURE_REASON_MESSAGES`. |
| [lib/seo/config.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/seo/config.ts) & [actions/auth.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/actions/auth.ts) | Added `NEXT_PUBLIC_SITE_URL` as fallback alongside `APP_URL` and `NEXT_PUBLIC_APP_URL`. |
| [tests/auth/google-oauth.test.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/tests/auth/google-oauth.test.ts) & [tests/security/pre-launch-readiness.test.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/tests/security/pre-launch-readiness.test.ts) | Added regression tests for `pkce_verifier_missing` classification, `code_exchange` stale cookie purge, `-code-verifier` suppression on successful redirects, and `www.aurivon.in/auth/callback` preservation in middleware. |

---

## 6. Verification & Tests Performed

- **TypeScript (`tsc --noEmit`):** Passed (exit `0`).
- **ESLint (`npm run lint`):** Passed (exit `0`).
- **Unit & Security Suites (in sandbox):** `tests/seo/seo-unit.test.ts`, `tests/security/three-portal-separation.test.ts`, `tests/security/pre-launch-readiness.test.ts`, `tests/auth/session.test.ts` — **4 test files passed, 59 tests passed**.
- **DB-Backed OAuth & Governance Suites:** `tests/auth/google-oauth.test.ts`, `tests/security/three-portal-separation.test.ts`, `tests/admin/founder-authority.test.ts` — **3 test files passed, 30 tests passed**.
- **Production Build (`npm run build -- --webpack`):** Compiled cleanly (`exit 0` verified after final edit).
- **Live Browser & Endpoint Verification Scope:**
  - Verified live initiation and redirect chain cleanly in headless Chrome on `https://aurivon-ocackuivh-aurivon1.vercel.app` (`/login`, `/seller/login`, `/admin/login`) all the way to `accounts.google.com`.
  - **Honest Limitation:** End-to-end interactive completion past Google's live login screen onto production `/auth/callback` **cannot pass yet** in production until the manual Vercel environment and domain fixes below are completed and these codebase updates are deployed.

---

## 7. Required Manual Vercel & Dashboard Checklist Before Live Retest

1. **Attach `aurivon.in` & `www.aurivon.in` to this Next.js Vercel project (Root Directory: `04-development/Swarna-Setu`):**
   - Set **Apex `aurivon.in` as the Primary Domain** and redirect **`www.aurivon.in` -> `aurivon.in`** (reversing the current `aurivon.in -> www.aurivon.in` static-site redirect).
2. **Add Missing Production & Preview Environment Variables in Vercel Project Settings:**
   - `DATABASE_URL`: Hosted Cloud Supabase PostgreSQL **Transaction Pooler URI** (`postgresql://postgres.<ref>:...@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true`) — missing on the live deployment (`503` on `/api/health`).
   - `DIRECT_URL`: Cloud Supabase Direct/Session URI (for migrations).
   - `NEXT_PUBLIC_SUPABASE_URL`: `https://kvydtfoiemisncqhlpvo.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Cloud Supabase anon/publishable key.
   - `SUPABASE_SERVICE_ROLE_KEY`: Cloud Supabase service role key.
   - `APP_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL`: `https://aurivon.in`
   - *(Verify all Production AND Preview scopes receive these env vars so both `aurivon.in` and preview `*.vercel.app` deployments do not fail `DATABASE_URL` lookup.)*
3. **Ensure Cloud Supabase Database Schema & Seed/Admin Roles Match Migrations:**
   - Run Prisma/SQL migrations against the hosted Cloud Supabase DB (`kvydtfoiemisncqhlpvo`) so `public.profiles`, `public.shop_memberships`, `public.platform_role_assignments`, and `public.audit_logs` exist.
4. **Verify Supabase Auth -> URL Configuration:**
   - **Site URL:** `https://aurivon.in`
   - **Redirect URLs:** `https://aurivon.in/auth/callback`, `https://www.aurivon.in/auth/callback`, `https://aurivon-ocackuivh-aurivon1.vercel.app/auth/callback`, `http://localhost:3000/auth/callback`.
5. **Deploy latest commit & verify live `/api/health` returns `HTTP 200 {"status":"healthy","database":"connected"}`**, then test interactive Google sign-in across Customer (`/login`), Seller (`/seller/login`), and Admin (`/admin/login`).
