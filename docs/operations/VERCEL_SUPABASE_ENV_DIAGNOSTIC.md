# AURIVON — Vercel Production Supabase Configuration Diagnostic

**Date:** 2026-12-04  
**Mode:** Strictly Read-Only Diagnostic (no files altered outside this report, no env vars added/removed, no keys rotated, no deployments, commits, pushes, or database resets performed)  
**Reported Error Message:**  
`"Sign-in is not yet connected for this deployment. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel Project Settings -> Environment Variables and redeploy."`

---

## 1. Exact Error Source & Trigger Paths

The reported message is defined verbatim as `SUPABASE_CONFIG_FRIENDLY_MESSAGE` in [lib/supabase/config.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/config.ts#L1-L2).

It can be surfaced by **four exact execution paths**:

1. **Client Pre-Flight Check in Google Sign-In ([google-sign-in-button.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/auth/google-sign-in-button.tsx#L43-L46)):**
   - Calls `isSupabasePublicConfigured()` ([lib/supabase/config.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/config.ts#L9-L13)), which checks:
     - `process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()`
     - `process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()`
   - If either value was empty or absent **when the browser JS bundle was built**, `isSupabasePublicConfigured()` returns `false` and displays `SUPABASE_CONFIG_FRIENDLY_MESSAGE` immediately when `"Continue with Google"` is clicked in `production`.
2. **Browser Client Initialization ([lib/supabase/client.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/client.ts#L8-L21)):**
   - Throws `"[CONFIGURATION ERROR] NEXT_PUBLIC_SUPABASE_ANON_KEY is required in production."` if `process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY` was missing at build time; caught by `normalizeSupabaseConfigError()` ([google-sign-in-button.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/auth/google-sign-in-button.tsx#L87-L91)) and displayed as `SUPABASE_CONFIG_FRIENDLY_MESSAGE`.
3. **Server Client Initialization inside Auth Server Actions ([lib/supabase/server.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/server.ts#L29-L35) & [lib/errors/db-error-mapper.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/errors/db-error-mapper.ts#L73-L76)):**
   - Server actions (`signInWithPortalAction`, `registerCustomerAction`, `requestPasswordRecoveryAction`, `getGoogleOAuthRedirectUrlAction`) call `createServerSupabase()`.
   - If `process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY` is missing in the **serverless runtime** environment, `lib/supabase/server.ts:34` throws `"[CONFIGURATION ERROR] NEXT_PUBLIC_SUPABASE_ANON_KEY is required in production."`. `mapDatabaseError()` converts that via `normalizeSupabaseConfigError()` into `SUPABASE_CONFIG_FRIENDLY_MESSAGE`.
4. **OAuth Callback Route ([app/auth/callback/route.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/auth/callback/route.ts#L387-L398)):**
   - If `createServerSupabase()` throws a `[CONFIGURATION ERROR]` at callback runtime, `/auth/callback` redirects to `/{portal}/login?error=oauth_failed&reason=config_missing`, which `resolveOAuthErrorDisplay()` maps via `OAUTH_FAILURE_REASON_MESSAGES.config_missing` ([lib/supabase/config.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/config.ts#L40)) to `SUPABASE_CONFIG_FRIENDLY_MESSAGE`.

---

## 2. Exact Root Cause Analysis (Why Configured Vercel Variables Still Fail Detection)

Inspection of the codebase alongside live probes of `https://aurivon-ocackuivh-aurivon1.vercel.app`, `https://aurivon.in`, `https://www.aurivon.in`, and `https://aurivon.vercel.app` establishes **why** the deployed application fails configuration detection even though those variable names exist under **Production** in Vercel:

### Finding A — Environment Scope & Build-Time Inlining Mismatch (Why `NEXT_PUBLIC_*` Reads Missing)
1. **Live deployment architecture discrepancy:**
   - `https://aurivon.in` -> `308` -> `https://www.aurivon.in` currently routes to a separate static landing project (`404 NOT_FOUND` on `/login`, `/seller/login`, `/auth/callback`, and `/api/health`).
   - `https://aurivon.vercel.app` and `https://aurivon-aurivon1.vercel.app` both return `404`.
   - The active Next.js deployment reachable externally is the deployment/preview URL `https://aurivon-ocackuivh-aurivon1.vercel.app`, which is still running an older build (`mobile-bottom-nav` absent) and does **not** reflect commits `cabaccc` yet.
2. **Next.js `NEXT_PUBLIC_*` build-time replacement (`Production`-only scope vs Preview / cached builds):**
   - Next.js statically inlines `process.env.NEXT_PUBLIC_SUPABASE_URL` and `process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY` **at build time** (`next build`) into client JS chunks (`lib/supabase/config.ts:10-11`, `lib/supabase/client.ts:9-10`, `lib/env.client.ts:32-33`).
   - Setting variables **only in Vercel's `Production` environment** does **not** inject them into **Preview** deployments (such as `*.vercel.app` preview/branch deployments, or deployments built prior to attaching the custom domain), nor does it retrofit an existing build without triggering a fresh rebuild **after** variables were saved for the matching environment scope (`Production` + `Preview`).
   - Live Chrome inspection on `https://aurivon-ocackuivh-aurivon1.vercel.app/login` confirmed that *that specific build (`ocackuivh`)* did receive `https://kvydtfoiemisncqhlpvo.supabase.co` and a JWT `anon` key at build time (`inlinedKeyFormat: "jwt_anon"`, `signInWithPortalAction` reached Supabase returning `"Invalid email or password"`). Therefore, any deployed URL displaying `"Sign-in is not yet connected for this deployment..."` was **built without `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` in that deployment's active Vercel environment scope or before a clean redeploy** (for example, a branch/Preview deployment while env vars are checked only for `Production`).

### Finding B — Missing Fallback for `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_ANON_KEY` & `POSTGRES_URL` vs `DATABASE_URL`
1. **Strict Single-Name Check in Supabase Code:**
   - All client/server/middleware factories (`lib/supabase/client.ts`, `lib/supabase/server.ts`, `lib/supabase/middleware.ts`, `lib/supabase/config.ts`) read **strictly**:
     - `process.env.NEXT_PUBLIC_SUPABASE_URL`
     - `process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - Note that Vercel's Supabase Marketplace integration auto-provisions `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` **without** the `NEXT_PUBLIC_` prefix. Because Next.js strips non-`NEXT_PUBLIC_` variables from browser bundles, `SUPABASE_PUBLISHABLE_KEY` can **never** be read by browser components (`client.ts` / `config.ts`). If `NEXT_PUBLIC_SUPABASE_ANON_KEY` is blank/missing in a deployment scope and only `SUPABASE_PUBLISHABLE_KEY` is present, both browser and server fail.
   - Similarly, `lib/supabase/admin.ts:18` checks strictly `process.env.SUPABASE_SERVICE_ROLE_KEY` (not `SUPABASE_SECRET_KEY`).
2. **Database Env Mismatch (`POSTGRES_URL` present vs `DATABASE_URL` missing):**
   - Your Vercel list contains `POSTGRES_URL` (created automatically by Vercel's Postgres/Supabase integration), **not `DATABASE_URL`**.
   - `prisma/schema.prisma:3` (`url = env("DATABASE_URL")`) and `lib/env.server.ts:15` check strictly `DATABASE_URL`.
   - Verified live on `https://aurivon-ocackuivh-aurivon1.vercel.app/api/health`: returns **HTTP `503`** (`Environment variable not found: DATABASE_URL.`). Even after Supabase Auth connects, OAuth callback profile sync (`app/auth/callback/route.ts`) fails until `DATABASE_URL` is configured.

---

## 3. Relevant Source Files & Line Numbers

| File & Lines | Variable(s) Checked | Behavior |
| :--- | :--- | :--- |
| [lib/supabase/config.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/config.ts#L1-L46) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Defines `SUPABASE_CONFIG_FRIENDLY_MESSAGE`, `isSupabasePublicConfigured()`, `normalizeSupabaseConfigError()`, and `config_missing`. |
| [lib/supabase/client.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/client.ts#L8-L24) | `NEXT_PUBLIC_SUPABASE_URL` (defaults to `http://127.0.0.1:54321`), `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser client; throws `[CONFIGURATION ERROR]` in production if `NEXT_PUBLIC_SUPABASE_ANON_KEY` was not inlined at build time. |
| [lib/supabase/server.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/server.ts#L29-L52) | `NEXT_PUBLIC_SUPABASE_URL` (defaults to `http://127.0.0.1:54321`), `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Server SSR client used by Server Components, Server Actions, and `/auth/callback`; throws `[CONFIGURATION ERROR]` if runtime key is absent. |
| [lib/supabase/middleware.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/middleware.ts#L23-L25) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Falls back silently to dummy key / localhost URL when missing instead of surfacing config status. |
| [lib/supabase/admin.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/supabase/admin.ts#L17-L22) | `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Privileged admin client; ignores `SUPABASE_SECRET_KEY`. |
| [lib/env.client.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/env.client.ts#L16-L48) | `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Validates optional `NEXT_PUBLIC_*` keys via static property access. |
| [lib/env.server.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/env.server.ts#L14-L16) | `APP_URL`, `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Server env validation invoked at `next.config.ts:5`; does not read `POSTGRES_URL` or `SUPABASE_SECRET_KEY`. |
| [prisma/schema.prisma](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/prisma/schema.prisma#L1-L4) | `DATABASE_URL` | Prisma datasource ignores `POSTGRES_URL`. |
| [components/auth/google-sign-in-button.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/auth/google-sign-in-button.tsx#L43-L92) | Reads `isSupabasePublicConfigured()` and `createClient()` | Primary UI trigger showing `"Sign-in is not yet connected..."` when build-time public keys are missing. |
| [lib/errors/db-error-mapper.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/errors/db-error-mapper.ts#L73-L76) | Wraps `[CONFIGURATION ERROR]` from `server.ts` | Surfaces `SUPABASE_CONFIG_FRIENDLY_MESSAGE` on email/password auth actions if `NEXT_PUBLIC_SUPABASE_ANON_KEY` is missing at runtime. |
| [components/auth/customer-login-view.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/auth/customer-login-view.tsx#L49-L51), [seller-login-view.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/seller/login/seller-login-view.tsx#L49-L51), [admin-login-view.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/admin/login/admin-login-view.tsx#L49-L51) | Renders `resolveOAuthErrorDisplay()` | Maps `reason=config_missing` to `SUPABASE_CONFIG_FRIENDLY_MESSAGE`. |

---

## 4. Expected vs Existing Vercel Environment Variable Compatibility

| Required by AURIVON | Existing in Your Vercel List | Browser Accessible? | Compatibility Gap |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | `NEXT_PUBLIC_SUPABASE_URL` | Yes (`NEXT_PUBLIC_` at build time) | Must be enabled for **both Production & Preview** (if testing `.vercel.app` previews) and followed by a **clean redeploy**. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes (`NEXT_PUBLIC_` at build time) | Same as above; also check value is non-empty/no trailing newline and comes from the hosted project `kvydtfoiemisncqhlpvo`. |
| *(Not currently read)* | `SUPABASE_PUBLISHABLE_KEY` | **No** (lacks `NEXT_PUBLIC_`) | Server could fall back if desired, **browser cannot**. Must never replace `NEXT_PUBLIC_SUPABASE_ANON_KEY`. |
| `SUPABASE_SERVICE_ROLE_KEY` | `SUPABASE_SERVICE_ROLE_KEY` | No (server-only) | Exact match; `SUPABASE_SECRET_KEY` is unused unless added as server fallback. |
| `DATABASE_URL` | `POSTGRES_URL` *(not `DATABASE_URL`)* | No (server-only) | **Broken in Vercel right now** (`/api/health` returns `503`: `Environment variable not found: DATABASE_URL.`). |
| `APP_URL`, `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL` | *(Verify in Vercel)* | Partially (`NEXT_PUBLIC_`) | Must point to live canonical origin (`https://aurivon.in`) once attached to the Next.js Vercel project. |

---

## 5. Verdict: Application Code vs Vercel Configuration vs Supabase Configuration

- **Primary Cause (Vercel Configuration & Deployment Scope):**
  1. Viewing a **Preview / non-Production** Vercel deployment (or a deployment created before env vars were saved / built with stale cache) when `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY` are only ticked for **Production** (not **Preview**), causing Next.js build-time inlining to leave them `undefined` in browser chunks.
  2. `aurivon.in` & `www.aurivon.in` currently point to an unrelated static landing project instead of this Next.js project (`04-development/Swarna-Setu`).
  3. **`DATABASE_URL` is missing** in Vercel while `POSTGRES_URL` exists (`503` on `/api/health`).
- **Secondary Code Resilience Gap (Application Code):**
  - `server.ts` / `middleware.ts` / `config.ts` do not gracefully support `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or server-only `SUPABASE_URL`/`SUPABASE_ANON_KEY` fallbacks, and Prisma/`env.server.ts` strictly require `DATABASE_URL` rather than falling back to `POSTGRES_URL`. *(Left unmodified per diagnostic-only constraint.)*
- **Supabase Configuration Status:**
  - The hosted Supabase Auth project (`kvydtfoiemisncqhlpvo.supabase.co`) **is active and working for OAuth initiation**, redirecting cleanly to Google OAuth (`680777741455-...`).

---

## 6. Security Notes

- **Never** expose `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `POSTGRES_URL`/`DATABASE_URL` credentials, or Google client secret under any `NEXT_PUBLIC_*` variable.
- Keep `SUPABASE_PUBLISHABLE_KEY` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` distinct from privileged keys (`SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY`) — only `NEXT_PUBLIC_SUPABASE_URL` and the public `NEXT_PUBLIC_SUPABASE_ANON_KEY` / publishable key belong in client bundles.
- Verify no copy/paste accidentally put `SUPABASE_SECRET_KEY` into `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

---

## 7. Minimum Safe Corrective Steps (Not Executed — For Your Approval)

### Step A — Vercel Dashboard Configuration (Required First, Zero Code Changes Needed for Env Detection)
1. **Confirm you are inside the exact Next.js Vercel project** connected to `aurivon-06/Aurivon` (`main`) with **Root Directory = `04-development/Swarna-Setu`**.
2. In **Vercel Project Settings -> Environment Variables**:
   - Check that `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` have **no extra whitespace**, match project `https://kvydtfoiemisncqhlpvo.supabase.co`, and are enabled for **both `Production` AND `Preview`** (if testing `.vercel.app` URLs).
   - Add **`DATABASE_URL`** using your Cloud Supabase Supavisor **Transaction Pooler** URI (`postgresql://postgres.kvydtfoiemisncqhlpvo:...@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true`) — and `DIRECT_URL` if running Prisma migrations — enabled for **Production & Preview**.
   - Ensure `APP_URL`, `NEXT_PUBLIC_APP_URL`, and `NEXT_PUBLIC_SITE_URL` match your active domain (`https://aurivon.in`).
3. **Move custom domain `aurivon.in` & `www.aurivon.in`** onto this Next.js Vercel project (`aurivon.in` Primary, `www.aurivon.in -> 308 -> aurivon.in`).
4. Trigger **Deployments -> Redeploy** **with "Use existing Build Cache" UNCHECKED** (required so Next.js re-inlines `NEXT_PUBLIC_*` variables cleanly).

### Step B — Optional Minimum Code Hardening (Requires Separate Approval)
- Optionally support `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (browser/server fallback) and server-side fallback from `POSTGRES_URL` -> `DATABASE_URL` / `SUPABASE_SECRET_KEY` -> `SUPABASE_SERVICE_ROLE_KEY` without changing auth security boundaries.

---

## 8. Post-Fix Verification Plan

1. Verify `GET https://<live-domain>/api/health` returns **`HTTP 200`** (`{"status":"healthy","database":"connected"}`).
2. Verify `GET https://<live-domain>/login`, `/seller/login`, and `/admin/login` load **without** `"Sign-in is not yet connected..."` when clicking **"Continue with Google"**.
3. Complete an actual interactive Google sign-in on Customer (`/login`), Seller (`/seller/login`), and Admin (`/admin/login`) on the live production domain and verify clean redirect + session persistence across page reloads.
