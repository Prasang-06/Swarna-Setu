# AURIVON — Three-Portal Implementation & Verification Report

**Date:** 2026-12-03  
**Workspace:** `04-development/Swarna-Setu`  
**Status:** Verified Complete

---

## 1. Portal Architecture & Route Map

| Portal | Login Entry Point(s) | Registration / Recovery Routes | Protected Application Routes | Guard Enforcement |
| :--- | :--- | :--- | :--- | :--- |
| **Customer Portal** | `/login` (primary), `/customer/login` (alias) | `/register`, `/customer/register`, `/forgot-password?portal=customer`, `/reset-password?portal=customer` | `/customer/account`, `/customer/orders`, `/customer/bookings`, `/customer/wishlist`, `/account`, `/checkout`, `/custom-request` | `middleware.ts` (`customer_protected`) + `requireCustomerSession` (`validateCustomerAccess`: active Supabase Auth user & `profiles.account_status = 'active'`) |
| **Seller / Jeweller Portal** | `/seller/login` | `/seller/register`, `/seller/accept-invite`, `/forgot-password?portal=seller`, `/reset-password?portal=seller` | `/seller`, `/seller/dashboard`, `/seller/onboarding` | `middleware.ts` (`seller_protected`) + `requireSellerSession(returnUrl, requestedShopId)` (`active` profile + active non-revoked `shop_memberships`, URL `?shopId=` isolated) |
| **Administrator Portal** | `/admin/login` | Public admin registration disabled (`forgot-password?portal=admin`, `reset-password?portal=admin`) | `/admin`, `/admin/dashboard` | `middleware.ts` (`admin_protected`) + `requireAdminSession` (`active` profile + authoritative `platform_role_assignments` / `platform_role_permissions`) |

---

## 2. Role & Access Control Matrix

| Role / Account State | Customer Portal | Jeweller / Seller Portal | Admin Console | Enforced Boundaries |
| :--- | :--- | :--- | :--- | :--- |
| **Guest (Unauthenticated)** | Storefront browsing only; protected pages redirect `HTTP 307` -> `/login?returnUrl=...` | Redirected `HTTP 307` -> `/seller/login?returnUrl=...` | Redirected `HTTP 307` -> `/admin/login?returnUrl=...` | Public browse only (`sitemap`, categories, public shops/products); private routes marked `noindex, nofollow` |
| **Customer (`active` profile, no shop/admin role)** | Full access (Dashboard, Profile, Orders, Quotations/Enquiries, Wishlist, Saved Addresses, Notifications, Settings) | Denied (`no_active_shop` -> `/seller/login`) | Denied (`forbidden` -> `/admin/login`) | Own account data strictly scoped by `session.user.id` and RLS |
| **Approved Seller (`verified` + `selling_status = 'active'`)** | Allowed via multi-role `WorkspaceSwitcher` without privilege changes | Full workspace for authorized `shop_id`s (Dashboard, Storefront, Products, Showcase Videos, Inventory, CSV Bulk Import, Orders, Quotations, Enquiries, Shop & Collect, Shop & Deliver, Shipments, Team RBAC, Delivery Settings, Subscriptions, Analytics) | Denied (`forbidden` -> `/admin/login`) | Passing an unauthorized `?shopId=` in URL triggers `unauthorized_shop` redirect; cross-shop actions denied |
| **Unverified Seller (`not_submitted` draft / `submitted` / `under_review`)** | Allowed if account is `active` | Gated Onboarding or Pending Verification Prep Mode only (Overview checklist, Profile, Physical Branches, and Pre-Launch Draft Prep for `submitted`/`under_review`) | Denied (`forbidden`) | Live Orders & Fulfilment, Enquiries & Quotations, Staff Management, Subscriptions, and Live Analytics remain locked until admin verification |
| **Suspended / Rejected Seller (`selling_status = 'suspended'` or `verification_status = 'rejected'`)** | Allowed only if profile itself is `active`; blocked across all portals if profile is `suspended` | **Restricted Access View** only (suspension/rejection notice, KYC review link, grievance appeal, multi-shop switch if another shop is active) | Denied (`forbidden`) | All operational tabs (`products`, `orders`, `analytics`, `subscription`, `branches`, `team`) hidden & server-guarded |
| **Platform Administrator (`active` profile + `platform_role_assignments`)** | Allowed via `WorkspaceSwitcher` | Allowed only if also holding an active `shop_memberships` record | Full Governance Console (`overview`, `orders` + `disputes` + `quotations`, `payments`, `shipments`, `verification`, `catalogue`, `content`, `taxonomy`, `enquiries`, `customers`, `sellers`, `users`, `subscriptions`, `pricing`, `analytics`, `notifications`, `security` + roles, `audit`, `settings`) | No auto-promotion; verified DB roles & `platform_role_permissions`; all login & governance mutations logged to `audit_logs` |
| **Unauthorized / Suspended User (`account_status != 'active'`)** | Blocked (`account_inactive`) | Blocked (`account_inactive`) | Blocked (`account_inactive`) | `hasActiveAccount` clears all memberships/roles fail-closed across SSR, OAuth callback, and server actions |

---

## 3. Authentication & Recovery Flow

1. **Email/Password Sign-In (`signInWithPortalAction` in `actions/auth.ts`):**
   - Rate-limited per email (`12` attempts / `15` min).
   - Authenticates via Supabase Auth (`supabase.auth.signInWithPassword`) sharing one underlying `auth.users` + `public.profiles` identity store.
   - Evaluates server-side `validateCustomerAccess` / `validateSellerAccess` / `validateAdminAccess`. If unauthorized for the selected portal, immediately calls `supabase.auth.signOut()` and throws `ForbiddenError`.
   - Never grants Seller or Admin roles by selecting a login URL; Admin logins write an audit record (`admin.session.login`).
2. **Google OAuth (`getGoogleOAuthRedirectUrlAction` -> `/auth/callback/route.ts`):**
   - Exchanges OAuth code via SSR cookies, atomic-upserts `profiles`, preserves active account check, enforces zero-trust portal validation:
     - `customer`: remains customer, lands on `/customer/account` (or sanitized `returnUrl`).
     - `seller`: enters `/seller/dashboard` (or `/seller/onboarding` for draft shops) if active showroom exists; users with zero active shops route to `/seller/onboarding` -> `/seller/register?oauth=seller` and cannot bypass KYC.
     - `admin`: rejects non-admin accounts and signs out immediately.
3. **Password Recovery (`requestPasswordRecoveryAction`, `completePasswordRecoveryAction`, `/forgot-password`, `/reset-password`):**
   - All three login pages (`/login`, `/seller/login`, `/admin/login`) link to portal-themed `/forgot-password?portal=...`.
   - Recovery dispatch uses rate-limited, honeypot-protected non-enumerating responses; `/auth/callback?type=recovery&portal=...` exchanges the recovery token into SSR cookies and routes to `/reset-password?portal=...`, which updates credentials via `supabase.auth.updateUser({ password })` and clears the recovery session before redirecting cleanly back to that portal's login URL.
4. **Multi-Role Switching (`WorkspaceSwitcher`):**
   - Renders only server-computed `availablePortals` (`buildSessionSummary` in `actions/auth.ts`), preventing privilege escalation.

---

## 4. Files Created & Updated (Three Separate Login Portals Pass)

- **Auth & Login Routes:**
  - Created `components/auth/customer-login-view.tsx`, `components/auth/customer-register-view.tsx`
  - Created `app/login/page.tsx`, `app/register/page.tsx`
  - Created `app/forgot-password/page.tsx`, `app/forgot-password/forgot-password-view.tsx`
  - Created `app/reset-password/page.tsx`, `app/reset-password/reset-password-view.tsx`
  - Created `app/seller/login/seller-login-view.tsx`, `app/admin/login/admin-login-view.tsx`
  - Updated `app/customer/login/page.tsx`, `app/customer/register/page.tsx`, `app/seller/login/page.tsx`, `app/admin/login/page.tsx` (SSR prop wiring eliminating Suspense loading flashes + Password Recovery links)
  - Updated `components/auth/portal-role-tabs.tsx` (Customer `/login` <-> Seller `/seller/login` public switcher; Admin portal isolated)
  - Updated `components/site-header.tsx` & `components/site-footer.tsx` (links aligned to `/login`, `/register`, `/seller/login`)
- **Middleware, Guards, Callback & Actions:**
  - Updated `middleware.ts`, `lib/auth/guards.ts`, `app/auth/callback/route.ts`, `app/robots.ts`, `actions/auth.ts`
- **Seller Isolation, Gating & Video Media:**
  - Updated `lib/seller/workspace.ts`, `app/seller/page.tsx`, `app/seller/dashboard/page.tsx` (server-enforced URL `?shopId=` verification via `requireSellerSession`)
  - Updated `app/seller/seller-dashboard-view.tsx` (strict `restricted` / `onboarding` / `pending_verification` / `active` navigation and workspace gating + Showcase Video gallery UI)
  - Updated `actions/catalogue.ts` & `app/api/media/[...path]/route.ts` (`uploadProductVideoAction`, `attachProductVideoUrlAction`, `removeProductVideoAction`, and private bucket `product-videos` authorized streaming)
- **Admin Governance Quotations & Disputes:**
  - Updated `actions/admin-operations.ts` (`listAdminQuotationsAction`, `listAdminDisputesAction`)
  - Updated `app/admin/components/admin-orders-panel.tsx` & `app/admin/admin-dashboard-view.tsx` (`Orders Across Shops`, `Disputes Queue`, `Quotations Across Shops`)
- **Tests Updated:**
  - Updated `tests/auth/google-oauth.test.ts` & `tests/security/three-portal-separation.test.ts`

---

## 5. Database Changes & Live RLS Verification

- **Database Schema / Migrations:** No schema tables dropped, reset, or altered; zero destructive changes performed (`prisma` + existing 18 Supabase SQL migrations preserved intact). Private video uploads reuse `Product.metadata.showcaseVideos` JSON storage alongside a dedicated private Supabase Storage bucket (`product-videos`) streamed exclusively through `/api/media/[...path]`.
- **Live PostgreSQL RLS Verification (`127.0.0.1:54322` via `pg_tables` & `pg_policies`):**
  - **Total `public` tables:** `63`
  - **Tables with RLS enabled (`rowsecurity = true`):** `63 / 63` (`100%`)
  - **Tables missing RLS policies (`policy_count = 0`):** `0` (`all 63 tables have 1–4 active RLS policies`, including `profiles` [4], `orders` [3], `notification_preferences` [3], `shops` [2], `products` [2], `shipments` [2], `shop_memberships` [1], `quotations` [1], `payments` [1], `platform_role_assignments` [1], `audit_logs` [1]).

---

## 6. Verification Results (Post-Final-Edit)

### A. Static & Production Build
- `tsc --noEmit` (`npx --prefix "04-development\Swarna-Setu" tsc --noEmit -p "04-development\Swarna-Setu\tsconfig.json" --typeRoots "04-development\Swarna-Setu\node_modules\@types"`): **Passed (`exit 0`)**. Note: plain `tsc` without `--typeRoots` inside the sandbox failed only when TypeScript climbed outside the workspace to `C:/Users/prasa/node_modules/@types/*`.
- `eslint .` (`npm --prefix "04-development\Swarna-Setu" run lint`): **Passed (`exit 0`)**.
- `next build --webpack`: **Passed (`exit 0`)**, compiled cleanly (`27.6s`) and TypeScript checked (`16.0s`), generating all static and dynamic portal/auth routes (`17/17` static pages + dynamic SSR portals & APIs). Note: Turbopack panicked on a Windows child-process PostCSS IPC error (`globals.css`), so `--webpack` was used for the production build.

### B. Automated Vitest Suites (`15 test files passed (15)`, `221 tests passed (221)` — `task-16929`, `--testTimeout=15000`)
- `tests/security/three-portal-separation.test.ts`: **6 passed**
- `tests/security/module13-security-hardening.test.ts`: **25 passed**
- `tests/security/pre-launch-readiness.test.ts`: **10 passed**
- `tests/auth/google-oauth.test.ts`: **15 passed**
- `tests/auth/session.test.ts`: **23 passed**
- `tests/auth/action-auth.test.ts`: **12 passed**
- `tests/database/mvp-workflows.test.ts`: **5 passed**
- `tests/orders/module09-orders-fulfilment.test.ts`: **10 passed**
- `tests/fulfilment/module09b-home-delivery.test.ts`: **12 passed**
- `tests/admin/module08-admin-governance.test.ts`: **13 passed**
- `tests/engagement/module07-engagement-e2e.test.ts`: **23 passed**
- `tests/catalogue/module05b-catalogue-inventory.test.ts`: **11 passed**
- `tests/subscriptions/module11-subscriptions.test.ts`: **20 passed**
- `tests/seo/seo-unit.test.ts`: **20 passed**
- `tests/discovery/discovery-unit.test.ts`: **16 passed**

### C. Live HTTP Verification Across All Six Test Identities (`http://localhost:3000`, `ALL_SIX_IDENTITY_PORTAL_HTTP_CHECKS_PASSED`)
1. **Customer:** `/customer/account` rendered `.portal-shell--customer` (`HTTP 200`); blocked from `/seller/dashboard` and `/admin/dashboard`.
2. **Approved Seller:** `/seller/dashboard` rendered `.portal-shell--seller` with full business navigation; supplying an unauthorized `?shopId=` in the URL was blocked (`unauthorized_shop`); blocked from `/admin/dashboard`.
3. **Unverified Seller (`submitted` / `pending`):** `/seller/dashboard` gated to Pending Verification prep mode (operational tabs `Orders & Fulfilment` and `Analytics & Exports` absent from HTML); blocked from `/admin/dashboard`.
4. **Suspended Seller (`suspended` / `suspended`):** `/seller/dashboard` rendered `Showroom Access Restricted` notice with operational workspace tabs locked/absent; blocked from `/admin/dashboard`.
5. **Administrator (`super_admin`):** `/admin/dashboard` rendered `.portal-shell--admin` with `Orders, Quotes & Disputes`, `Roles & Security Monitor`, and full governance console.
6. **Unauthorized / Suspended User (`account_status = 'suspended'`):** Blocked (`account_inactive`) across `/customer/account`, `/seller/dashboard`, and `/admin/dashboard`.
7. **Session Refresh & Logout:** Supabase `refreshSession()` preserved strict seller access without escalation; post-sign-out requests restored `HTTP 307` login redirects.

---

## 7. Known / Unresolved Issues

1. **Analytics DB Check Constraint (`chk_analytics_event_name`):** Existing PostgreSQL check constraint on `public.analytics_events` rejects newer event names (`customer_registered`, `page_view`, etc.) with `23514`; errors are safely caught in `lib/analytics/events.ts` without blocking auth or commerce workflows. Needs a future approved schema migration to expand allowed constraint values.
2. **Direct Buy Live-DB Test Fixture (`tests/catalogue/direct-buy.test.ts`):** Previously observed pre-existing failure in live-DB `beforeAll` (`profiles_id_fkey`) due to test fixture inserting profiles without prerequisite `auth.users` rows; not re-run in this pass's 15-file suite.
3. **Live Email Delivery for Recovery / Google Consent UI:** Password recovery dispatch and Google OAuth redirect URL generation + callback code exchange were verified in tests and server-rendered routes; end-to-end inbox link clicking and interactive Google browser consent require real SMTP/Google OAuth credentials in `.env` during manual QA.
