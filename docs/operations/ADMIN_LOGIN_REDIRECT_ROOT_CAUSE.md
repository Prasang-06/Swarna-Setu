# AURIVON — Admin Login Redirect Root-Cause & Remediation Report

**Date:** 2026-12-03  
**Workspace:** `04-development/Swarna-Setu`  
**Status:** Auth Flow Fixed & Verified; Account Admin Role Provisioning Pending Explicit Founder Approval

---

## 1. Exact Root Cause

Inspecting the live local Supabase Auth database (`auth.users`, `auth.identities`, `auth.sessions`, `auth.flow_state`, `auth.audit_log_entries`), public RBAC schema (`public.profiles`, `public.platform_role_assignments`, `public.platform_role_permissions`, `public.platform_permissions`, `public.shop_memberships`), live analytics (`public.analytics_events`), running Docker `supabase_auth` environment configuration, and application code identified **three interacting root causes**:

1. **Supabase GoTrue `GOTRUE_URI_ALLOW_LIST` Stripped `?portal=admin` & Routed Google OAuth Back to Customer Storefront (`http://127.0.0.1:3000`):**
   - `GoogleSignInButton` (`components/auth/google-sign-in-button.tsx`) previously passed `redirectTo: "http://localhost:3000/auth/callback?portal=admin"` (including query parameters).
   - The running Supabase GoTrue container (`supabase/config.toml`) only listed exact bare URIs (`"http://localhost:3000/auth/callback"`, `"http://127.0.0.1:3000/auth/callback"`) in `additional_redirect_urls` (`GOTRUE_URI_ALLOW_LIST`), without query wildcard rules.
   - Live `auth.flow_state` proof: calling GoTrue `/auth/v1/authorize` **with** `?portal=admin` stored `flow_state.referrer = "http://127.0.0.1:3000"` (`GOTRUE_SITE_URL`, the Customer Storefront root!), whereas calling **without** query params preserved `"http://localhost:3000/auth/callback"`.
   - On live Google logins recorded on `2026-12-02` and `2026-12-03` (`17:06:37Z`–`17:10:46Z`), **every single `auth.flow_state` row** had `referrer = "http://127.0.0.1:3000"`. Post-OAuth redirects landed directly on the Customer Storefront `/` (`?code=...`), bypassing `/auth/callback?portal=admin`, allowing browser `@supabase/ssr` URL detection to complete the session directly on the Customer Storefront (confirmed by `analytics_events` showing `referrerHost: "accounts.google.com"` while browsing `/category/mangalsutras` and `/category/necklaces`, with zero `admin.session.*` or `logout` events in `auth.audit_log_entries`).

2. **Chunked Supabase Session Cookie Purge Gap on Rejected `/auth/callback` Admin Denials:**
   - Inside `app/auth/callback/route.ts`, `exchangeCodeForSession(code)` buffered chunked Supabase tokens (`.0`, `.1`) into `cookiesToSetLater` before `validateAdminAccess(session)` ran.
   - When `validateAdminAccess(session)` returned `forbidden` and called `supabase.auth.signOut()`, Next.js Route Handler `cookieStore.getAll()` only reflected incoming request cookies, so `buildRedirect()` could replay buffered `cookiesToSetLater` session tokens if chunk deletion did not override every `sb-*` cookie name explicitly.

3. **Zero Administrator Role Assigned to Existing Real Accounts in `public.platform_role_assignments`:**
   - Neither real authenticated account in `auth.users` currently holds an entry in `public.platform_role_assignments` (and neither has a password configured — both authenticate exclusively via Google OAuth). Without a provisioned role row, `validateAdminAccess(session)` correctly denies Admin access and treats both profiles strictly as active Customer identities.

---

## 2. Actual Role & Status of Existing Real Accounts

Inspected from live PostgreSQL (`127.0.0.1:54322`, non-test accounts only; no secrets/passwords accessed or exposed):

| Account Email | Profile / Auth UUID | Auth Provider (`has_password`) | `profiles.account_status` | `platform_role_assignments` | `shop_memberships` | Effective Resolved Role |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `prasangborkute12@gmail.com` | `e6c509de-946e-439a-89a6-1730c96cf9e3` | `google` (`false`) | `active` | None (`0` rows) | None (`0` rows) | **Customer** |
| `connectaurivon@gmail.com` | `85d78146-64b4-4515-af85-8af9000e8b49` | `google` (`false`) | `active` | None (`0` rows) | None (`0` rows) | **Customer** |

*Note:* Seeded RBAC roles (`super_admin`, `ops_admin`, `verification_admin`, `moderation_admin`, `support_admin`, `finance_admin`) and `19` permission mappings for `super_admin` already exist in `public.platform_permissions` and `public.platform_role_permissions`; all existing `platform_role_assignments` rows in the local DB currently belong strictly to automated test fixtures (`@aurivon.test` / `tax.admin.*@example.com`).

---

## 3. Database Tables & Relationships Used

1. **`auth.users` & `auth.identities`:** Stores verified Supabase Auth identities and login providers (`google`, `email`).
2. **`public.profiles` (`id -> auth.users.id`):** Holds `display_name`, `email`, `phone`, and `account_status` (`active` invariant enforced fail-closed).
3. **`public.platform_role_assignments` (`user_id -> public.profiles.id`):** Stores explicit admin grants (`role_code`, `assigned_by`, `assigned_at`, `revoked_at`). Roles are **never** stored on `public.profiles`.
4. **`public.platform_role_permissions` & `public.platform_permissions`:** Maps each `role_code` to granular permissions (`platform.admin`, `platform.settings.manage`, `shops.manage`, `shops.verify`, `catalogue.manage`, `audit.read`, `admin.users.manage`, `orders.read`, `orders.manage`, `payments.read`, `disputes.manage`, etc.).
5. **`public.shop_memberships` (`user_id -> profiles.id`, `shop_id -> shops.id`):** Enforces tenant-scoped seller roles (`owner`, `manager`, `staff`).
6. **`public.audit_logs`:** Records immutable entries for admin logins (`admin.session.login`, `admin.session.login_oauth`), governance mutations, and CLI role provisioning.

---

## 4. Files Changed

- [components/auth/google-sign-in-button.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/components/auth/google-sign-in-button.tsx): Stores requested `portal` and `returnUrl` in short-lived `SameSite=Lax` cookies (`aurivon_oauth_portal`, `aurivon_oauth_return_url`) and passes bare exact `${origin}/auth/callback` as `redirectTo` so GoTrue allowlist validation never strips intent or falls back to `site_url`.
- [app/auth/callback/route.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/auth/callback/route.ts): Resolves `portal` (`query -> cookie -> returnUrl` prefix -> `"customer"` fallback), clears OAuth intent cookies on every response, and explicitly expires every buffered/request `sb-*` cookie (`Max-Age=0`, `purgeSessionCookies: true`) on `forbidden` / `account_inactive` rejections.
- [middleware.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/middleware.ts): Forwards `GET /?code=...` (`307`) to `/auth/callback` with query parameters intact before browser storefront hydration can silently consume PKCE codes in customer context.
- [supabase/config.toml](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/supabase/config.toml): Added `http://localhost:3000/**`, `http://localhost:3000/auth/callback?*`, `http://127.0.0.1:3000/**`, and `http://127.0.0.1:3000/auth/callback?*` to `additional_redirect_urls`.
- [lib/auth/session.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/auth/session.ts), [actions/auth.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/actions/auth.ts), [lib/auth/guards.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/lib/auth/guards.ts): Resolved DB-mapped `platformPermissions` onto `AppSession` and evaluated them in `validateAdminAccess` alongside `VALID_ADMIN_ROLES`.
- [app/admin/login/admin-login-view.tsx](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/app/admin/login/admin-login-view.tsx): Clarified explicit `forbidden` error explaining missing `platform_role_assignments` grant.
- [scripts/grant-admin-role.mjs](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/scripts/grant-admin-role.mjs): Added explicit `--dry-run` / `--confirm` audited admin provisioning CLI script.
- [tests/auth/google-oauth.test.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/tests/auth/google-oauth.test.ts) & [tests/security/three-portal-separation.test.ts](file:///c:/Users/prasa/OneDrive/Desktop/swarnsetu%202/04-development/Swarna-Setu/tests/security/three-portal-separation.test.ts): Added cookie-based `portal=admin` regression tests, chunked `sb-*` cookie purge verification, and DB-backed permission test.

---

## 5. Authentication Flow (Before vs. After)

### Before
`/admin/login` (Google Sign-In) -> `redirectTo = http://localhost:3000/auth/callback?portal=admin` -> GoTrue `GOTRUE_URI_ALLOW_LIST` rejected exact URI mismatch -> stored `referrer = http://127.0.0.1:3000` -> Google returned to `/?code=...` -> Storefront rendered `/` and `@supabase/ssr` exchanged code on Customer Storefront, silently logging the user into Customer Portal without ever running `/auth/callback` admin validation.

### After
`/admin/login` -> `GoogleSignInButton` sets `aurivon_oauth_portal=admin` + redirects to exact `origin/auth/callback` (and `middleware.ts` forwards any stray `/?code=...` -> `/auth/callback`) -> `/auth/callback` exchanges code -> `loadSessionDirectForUser` loads `profiles` + `platform_role_assignments` + `platform_role_permissions` -> `validateAdminAccess(session)`:
- **Authorized Admin:** Logs `admin.session.login_oauth` in `audit_logs`, retains SSR session cookies, redirects strictly to `/admin/dashboard`.
- **Non-Admin Account:** Signs out Supabase Auth, explicitly purges all `sb-*` cookies (`Max-Age=0`), clears intent cookies, and redirects strictly to `/admin/login?error=forbidden`. Never redirects to Customer Portal.

---

## 6. Admin Provisioning Status

- **Current State:** No real user account has been auto-promoted. Both `prasangborkute12@gmail.com` and `connectaurivon@gmail.com` remain standard active Customers pending explicit founder approval.
- **Prepared Provisioning Mechanism (`--dry-run` verified cleanly on both emails):**
  - Existing in-app action for already-active super admins: `assignPlatformRoleAction` in `actions/admin-operations.ts` (`Security Monitor & Roles`).
  - Bootstrap / operator CLI script: `scripts/grant-admin-role.mjs` (validates `auth.users` + `public.profiles`, checks `platform_role_permissions`, requires `--confirm --reason "..."`, writes `platform_role_assignments` + `audit_logs`).
- **Awaiting Founder Approval:** Confirm which account (`prasangborkute12@gmail.com` or `connectaurivon@gmail.com`) should be assigned `super_admin` before executing the grant.

---

## 7. Verification Results (Post-Final-Edit)

- **`tsc --noEmit`** (`--typeRoots "04-development\Swarna-Setu\node_modules\@types"`): **Passed (`exit 0`)**.
- **`eslint .`:** **Passed (`exit 0`)**.
- **`next build --webpack`:** **Passed (`exit 0`, compiled in `19.0s`, TypeScript in `47s`, `17/17` static + all dynamic routes).**
- **Vitest Auth, OAuth, RBAC & Governance Suite (`7 test files passed (7)`, `101 tests passed (101)`):**
  - `tests/auth/google-oauth.test.ts`: **17 passed** (includes `aurivon_oauth_portal=admin` cookie resolution, chunked cookie purge on rejection, and authorized admin redirect to `/admin/dashboard`).
  - `tests/security/three-portal-separation.test.ts`: **6 passed**.
  - `tests/security/module13-security-hardening.test.ts`: **25 passed**.
  - `tests/auth/session.test.ts`: **23 passed**.
  - `tests/auth/action-auth.test.ts`: **12 passed**.
  - `tests/database/mvp-workflows.test.ts`: **5 passed**.
  - `tests/admin/module08-admin-governance.test.ts`: **13 passed**.
- **Live HTTP Verification (`http://localhost:3000`):**
  - `/api/health`: `HTTP 200` (`{"status":"healthy","database":"connected"}`).
  - `GET http://localhost:3000/?code=probe123`: `HTTP 307` -> `/auth/callback?code=probe123`.
  - `GET http://localhost:3000/auth/callback?code=bad_code` with `Cookie: aurivon_oauth_portal=admin`: `HTTP 307` -> `http://localhost:3000/admin/login?error=oauth_failed` (with `Max-Age=0` cleanup).
  - `verify-six-identities-live-http.mjs` (`ALL_SIX_IDENTITY_PORTAL_HTTP_CHECKS_PASSED`): Verified isolated Customer (`/customer/account`), Approved Seller (`/seller/dashboard` + URL `?shopId=` block), Unverified Seller, Suspended Seller, Authorized Administrator (`/admin/dashboard` rendering `.portal-shell--admin`), Unauthorized/Suspended User, session refresh, and sign-out.
- **Admin CLI Dry-Run:** Verified `--dry-run` on `prasangborkute12@gmail.com` (`e6c509de-946e-439a-89a6-1730c96cf9e3`) and `connectaurivon@gmail.com` (`85d78146-64b4-4515-af85-8af9000e8b49`) — both exited `0` with `19` `super_admin` permissions resolved and zero DB mutations.

---

## 8. Remaining Issues

1. **Founder Account Promotion Pending Approval:** Neither `prasangborkute12@gmail.com` nor `connectaurivon@gmail.com` can enter `/admin/dashboard` until the founder explicitly approves granting `super_admin` to the chosen account. (Authorized temporary test admin logins into `/admin/dashboard` succeeded cleanly end-to-end.)
2. **Docker Config Reload on Next `supabase stop/start`:** `supabase/config.toml` has been updated with wildcard redirect patterns (`/**` and `/auth/callback?*`); while running without container restart, our cookie-based `origin/auth/callback` fix ensures the active container already resolves cleanly without needing immediate restart.
3. **Analytics Check Constraint (`chk_analytics_event_name`):** Pre-existing non-blocking constraint warning logged on `customer_registered` / `page_view` inside `lib/analytics/events.ts`.
