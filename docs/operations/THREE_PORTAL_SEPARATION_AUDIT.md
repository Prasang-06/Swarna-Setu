# AURIVON — Three-Portal Separation, Role-Based UX & Authorization Audit

**Audit Date:** 2026-12-02  
**Workspace:** `04-development/Swarna-Setu`  
**Status:** Phase 2 Complete — Verified

---

## 1. Executive Root-Cause Diagnosis: Why All Three Portals Appear Similar or Misroute Users

The similarity and role-routing confusion across AURIVON's Customer, Seller/Jeweller, and Administrator interfaces is **not purely visual**. It stems from four structural, routing, authorization, and implementation causes observed across the codebase and live local database:

### Cause 1 — Shared Structural Shell & Absent Layout-Level Portal Boundaries
- All four protected layout files (`app/customer/layout.tsx`, `app/account/layout.tsx`, `app/seller/layout.tsx`, and `app/admin/layout.tsx`) merely pass `return children;` with metadata only, providing zero distinct portal chrome or navigation shell.
- `SiteHeader` (`components/site-header.tsx:188-190`) is globally mounted in `app/layout.tsx` and only suppresses itself on `pathname.startsWith("/seller") || pathname.startsWith("/admin")`. As a result, `/account` and `/customer/*` render inside the public storefront shopping header, mega-category navigation, and `SiteFooter` rather than a dedicated customer workspace shell.
- Both `SellerDashboardView` (`app/seller/seller-dashboard-view.tsx`) and `AdminDashboardView` (`app/admin/admin-dashboard-view.tsx`) reuse the exact same structural layout CSS classes (`.dashboard-shell`, `.dashboard-sidebar`, `.sidebar-link`, `.dashboard-topbar`, `.metric-grid`, `.panel`, `.data-table` in `app/globals.css:2874-3053`) and shared visual tokens without distinct portal color identities, header badges, or role-differentiated shell components.

### Cause 2 — Missing Role Chooser at Sign-In, Default Customer Routing & Broken Multi-Role Switching
- Desktop `SiteHeader` (`components/site-header.tsx:500-507`) only displays a single **Sign In** link pointing to `/customer/login`. Links to `/seller/login` and `/admin/login` are hidden in the mobile menu drawer or footer (`components/site-footer.tsx:68, 95`).
- Because `validateCustomerAccess` (`lib/auth/guards.ts:34-42`) allows any active account (`hasActiveAccount`), Seller and Admin accounts signing in via `/customer/login` succeed and are redirected to `/customer/account` — leading them directly to the Customer UI without prompt or workspace switcher.
- `app/auth/callback/route.ts:23-26` defaults `portal` to `"customer"` if the `portal` query parameter is omitted/stripped during OAuth redirect.
- `buildSessionSummary` (`actions/auth.ts:61-66`) collapses all roles into one derived `portalRole` (`admin > seller > customer`) and neither the storefront header nor portal sidebars provide a **multi-role workspace switcher** for users holding multiple legitimate roles (e.g., Customer + Seller or Admin + Seller).

### Cause 3 — Broken Google OAuth Seller Onboarding Loop & Duplicate Route Prop Drift
- When a new user authenticates via Google on `/seller/login` or `/seller/register` with no active shop membership, `app/auth/callback/route.ts:215` redirects to `/seller/onboarding`. However, `app/seller/onboarding/page.tsx:13` immediately calls `requireSellerSession("/seller/onboarding")` which requires an existing active shop (`no_active_shop`), looping the user straight back to `/seller/login?error=no_active_shop`!
- `/seller` (`app/seller/page.tsx`) vs `/seller/dashboard` (`app/seller/dashboard/page.tsx`) and `/admin` (`app/admin/page.tsx`) vs `/admin/dashboard` (`app/admin/dashboard/page.tsx`) are duplicate protected routes whose server loaders drifted: `/admin/dashboard` (the default admin login destination) omits 5 initial workspace props (`initialPricingDashboard`, `initialTaxonomyWorkspace`, `initialEngagementWorkspace`, `initialCustomRequests`, `initialEngagementReports`), and `/seller/dashboard` omits `initialProductsTotal` / `initialCatalogueCapabilities`.
- Live database inspection (`127.0.0.1:54322`) also showed active profiles with role-onboarding mismatches (e.g., `Master Jeweller` active profile `a0426426...` with `shops: []`), illustrating why Seller login bounces accounts with zero active shop memberships.

### Cause 4 — Incomplete Portal Modules & Backend RBAC Gaps
- **Customer Portal Gaps (`app/account/customer-account-view.tsx`):** Missing Dashboard overview KPIs, missing **My Quotations** UI (`actions/quotations.ts` customer actions exist but are unused in UI), missing **Saved Addresses** CRUD UI (`CustomerAddress` only wired inside `/checkout`), and legacy stubbed `bookings`/`disputes`/`reviews` tabs (`orders = []`, `shops = []`, `"Vandana Deshmukh"` / `"SS-26041"` stubs).
- **Seller Portal Gaps:** `SellerOrdersPanel` lacks visibility/response actions for customer `OrderDispute` and `OrderCancellationRequest` records; quotations live solely inside enquiries without dedicated top-level navigation access.
- **Admin Portal Gaps:** Missing UI for **Roles & Permissions** assignment (`PlatformRoleAssignment` management), **Payments & Refunds** (`OrderRefundRequest` & payment ledger), **Shipments & Delivery/Collection Monitoring**, and **Security / Operational Monitoring**; `section === "users"` (`admin-dashboard-view.tsx:2787`) is omitted from `ADMIN_SECTIONS`.
- **RBAC / Auth Action Gaps:**
  - `actions/notifications.ts:257-275`: `processNotificationOutboxAction` lacks admin/permission check.
  - `actions/fulfilment.ts`: `getShopDeliverySettingsAction` lacks auth; delivery settings & shipment/dispatch/OTP mutations (`updateShopDeliverySettingsAction`, `createShipmentAction`, `dispatchShipmentAction`, `updateShipmentStatusAction`, `verifyDeliveryPasscodeAction`) check shop membership without evaluating shop-level permissions.
  - `actions/orders.ts`: `assertShopOrderStaff` fetches `permissions` but never evaluates them; `requestOrderCancellationAction` and `openOrderDisputeAction` omit `revokedAt: null` and order permission checks.
  - `actions/subscriptions.ts:171-198`: `submitManualSettlementAction` accepts any `staff` member instead of owner/billing-authorized member.
  - `app/api/subscriptions/process-renewals/route.ts:18`: checks typo `"platform_admin"` instead of `"platform.admin"` / effective permissions.
  - `lib/auth/guards.ts`: `VALID_ADMIN_ROLES` checks static role codes rather than resolved `platform_role_permissions`; `middleware.ts` classifies `/checkout` as public and strips query parameters from `returnUrl` on redirect.

---

## 2. Role & Permission Matrix (Baseline Audit)

| Role Scope | Expected Portal Access | Effective DB Permissions | Current Enforcement Gaps Identified |
| :--- | :--- | :--- | :--- |
| **Customer** (active `profiles` row, no shop/admin needed) | Customer Portal (`/account`, `/customer/*`, `/checkout`, `/custom-request`) | Own profile, orders, quotations, enquiries, wishlist, addresses, notifications | Legacy stubs in `bookings`/`disputes`/`reviews`; missing Customer Quotations & Saved Addresses panels |
| **Seller Owner** (`shop_memberships.role = 'owner'`, `status = 'active'`, `revoked_at IS NULL`) | Jeweller Portal (`/seller`, `/seller/dashboard`) + optional Customer browsing | Full showroom operations across own `shop_id` only | `orders.ts` & `fulfilment.ts` bypass granular checks; OAuth onboarding loop blocks new Google sellers |
| **Seller Manager / Staff** (`shop_memberships.role IN ('manager','staff')`, `revoked_at IS NULL`) | Scoped Jeweller Portal sections matching `shop_membership_permissions` | Subset granted by Owner (`catalogue.*`, `inventory.*`, `orders.*`, `quotations.*`, `pricing.*`, `branches.manage`, `enquiries.*`, `staff.*`, `reports.read`, `subscription.read`) | Basic `staff` without `orders.*` can dispatch shipments, verify delivery OTP, update orders, or submit subscription settlements |
| **Platform Admin** (`platform_role_assignments.revoked_at IS NULL`) | Admin Governance Console (`/admin`, `/admin/dashboard`) | Resolved from `platform_role_permissions` (`platform.admin`, `platform.settings.manage`, `shops.manage`, `shops.verify`, `catalogue.manage`, `audit.read`, `admin.users.manage`, `orders.*`, `payments.read`, `disputes.manage`, `moderation.*`, `reports.*`) | `process-renewals` typo (`platform_admin`); custom DB roles ignored by `VALID_ADMIN_ROLES`; some admin actions omit granular permission checks |
| **Multi-Role User** (e.g. Seller + Customer or Admin + Seller) | Authorized portals matching server-verified DB roles | Strictly independent per portal; **no automatic escalation** | No portal switcher UI; `SiteHeader` routes solely by highest precedence `portalRole` |

---

## 3. Planned Remediation Scope (Phase 2)

1. **Dedicated Portal Shells & Distinct Role-Based Visual Architecture:**
   - **Customer Portal (`CustomerPortalShell`):** Clean, warm ivory & champagne-gold dedicated customer dashboard shell with dedicated portal sidebar, Customer badge, direct storefront link, working Dashboard Overview, Profile, Orders (Direct + Collect + Deliver + Disputes/Cancellations), Quotations & Enquiries (live DB + Accept/Decline/Revise), Wishlist, Saved Addresses CRUD, Notifications, and Account Settings.
   - **Seller / Jeweller Portal (`SellerPortalShell`):** Business-centric dark emerald-charcoal header + dedicated merchant sidebar grouped around Operations (Dashboard, Orders & Fulfilment, Enquiries & Quotations), Catalogue (Products, Inventory, Bulk CSV), Showroom (Profile, Branches, Onboarding/KYC), and Business Management (Team/RBAC, Delivery Config, Subscription & Invoices, Analytics & Exports), plus unified `/seller` and `/seller/dashboard` server data loaders and fixed Google OAuth onboarding route guard (`requireAuthenticatedSessionForOnboarding`).
   - **Administrator Portal (`AdminPortalShell`):** Distinct obsidian/steel-blue Governance Console shell with permission-scoped navigation covering Overview, Jewellers & KYC, Customers & Users, Moderation, Categories, Gold Rates & Pricing, Orders & Quotations, Payments & Refunds, Shipments & Delivery Monitoring, Subscriptions, Analytics & Reports, Notifications & Broadcasts, Roles & Permissions Assignment, Audit Logs, Platform Settings, and Security & Operational Monitoring, plus unified `/admin` and `/admin/dashboard` server data loaders.
2. **Role Selection on Login & Zero-Trust Workspace Switcher:**
   - Role/portal selector tabs (`Customer` | `Jeweller` | `Admin`) across `/customer/login`, `/seller/login`, `/admin/login` (navigating strictly to each portal's dedicated route so server-side zero-trust portal checks never blur), plus a **Portal Switcher** inside `SiteHeader` and all three portal headers rendering only workspaces verified server-side for the signed-in user.
   - Pass `?returnUrl` across auth links, preserve query params in `middleware.ts` redirects, and classify `/checkout` as `customer_protected`.
3. **Authorization & Security Hardening:**
   - Patch every permission gap identified in `actions/notifications.ts`, `actions/fulfilment.ts`, `actions/orders.ts`, `actions/subscriptions.ts`, `actions/admin.ts`, `actions/inventory.ts`, `app/api/subscriptions/process-renewals/route.ts`, and `lib/auth/guards.ts`.
4. **Independent Verification & Final Report Update:**
   - Run automated unit + DB integration suites across separate Customer, Seller, and Admin test accounts verifying all 12 requirements in Section 8, plus `tsc`, `eslint`, and `next build`, and update this document with final changed files and exact verification results.

---

## 4. Changed Files & Implemented Architecture (Phase 2)

### A. Authentication, Role Selection, Multi-Role Switching & Route Guards
- `actions/auth.ts`: Added `availablePortals?: PortalType[]` in `SessionSummary` / `buildSessionSummary`; lowercased email and wrapped `db.profile.upsert` in `try/catch` inside `loadSessionDirectForUser`.
- `middleware.ts`: Classified `/checkout` and `/checkout/` under `customer_protected` and preserved full `pathname + search` in `returnUrl`.
- `app/seller/onboarding/page.tsx`: Redirects authenticated active users with zero active shop memberships to `/seller/register?oauth=seller` while keeping unauthenticated or inactive users guarded by `requireSellerSession("/seller/onboarding")`.
- `components/auth/portal-role-tabs.tsx`: Created `<PortalRoleTabs />` for switching between Customer (`/customer/login`), Jeweller (`/seller/login`), and Admin (`/admin/login`) login routes.
- `components/auth/workspace-switcher.tsx`: Created `<WorkspaceSwitcher />` rendering only server-verified workspaces (`availablePortals`) without automatic privilege escalation.
- `app/customer/login/page.tsx`, `app/seller/login/page.tsx`, `app/admin/login/page.tsx`: Wired `<PortalRoleTabs />` (plus `returnUrl` forwarding to `/customer/register`).
- `components/site-header.tsx`: Suppresses duplicate shopping header inside Customer Portal workspace routes (`/account`, `/customer/account`, `/customer/orders`, `/customer/bookings`, `/customer/wishlist`) leaving `<SavedDrawer />` and `<CartDrawer />`; adds desktop Sign In 3-role dropdown menu (`Customer`, `Jeweller Showroom`, `Platform Admin`) & mobile portal links when signed out; adds `<WorkspaceSwitcher currentPortal="storefront" ... />` when signed in with multi-portal access.

### B. Dedicated Portal Shells & Complete Portal Modules
- `app/globals.css`: Added CSS design system classes for `.portal-role-tabs` (`light` / `dark` / `slate`), `.workspace-switcher` / `.workspace-pill`, `.header-signin-wrap` / `.header-signin-menu`, `.portal-identity-strip`, `.portal-breadcrumbs`, `.portal-badge-chip`, `.portal-shell--customer`, `.portal-shell--seller`, and `.portal-shell--admin`.
- **Customer Portal (Warm Ivory / Champagne Shell — `.portal-shell--customer`):**
  - `app/account/customer-account-view.tsx`: Dedicated customer dashboard shell covering Dashboard Overview, Orders, Quotations & Enquiries, Wishlist, Saved Addresses, Notifications, Profile, and Account Settings; removed legacy `"Vandana Deshmukh"` / `"SS-26041"` stubs.
  - `app/account/components/customer-orders-panel.tsx`: Removed hardcoded `"Sitabuldi Flagship"` fallback.
  - `app/account/components/customer-quotations-panel.tsx`: Customer quotations & enquiries panel.
  - `app/account/components/customer-addresses-panel.tsx`: Saved addresses CRUD panel.
  - `app/account/components/customer-account-settings-panel.tsx`: Account settings panel.
  - `app/account/page.tsx`, `app/customer/account/page.tsx`: Unified Customer Portal workspace data loading.
- **Seller / Jeweller Portal (Dark Espresso-Gold Merchant Desk — `.portal-shell--seller`):**
  - `lib/seller/workspace.ts`: Added unified `loadSellerDashboardWorkspace` server loader.
  - `app/seller/page.tsx`, `app/seller/dashboard/page.tsx`: Unified on `loadSellerDashboardWorkspace` so both routes receive identical props.
  - `app/seller/seller-dashboard-view.tsx`: Dedicated `portal-shell--seller` Merchant Desk sidebar (4 grouped business categories), breadcrumbs, `Jeweller Workspace` chip, and `WorkspaceSwitcher`.
  - `app/seller/components/seller-orders-panel.tsx`: Added Purchase/Fulfilment filter tabs (`All` / `Direct Buy` / `Shop & Collect` / `Shop & Deliver` / `Quotation Orders`).
- **Administrator Governance Console (Obsidian-Slate Governance Shell — `.portal-shell--admin`):**
  - `lib/admin/workspace.ts`: Unified Admin Console server loader.
  - `app/admin/page.tsx`, `app/admin/dashboard/page.tsx`: Unified on `lib/admin/workspace.ts`.
  - `actions/admin-operations.ts`: Added `listAdminPaymentsAndRefundsAction`, `reviewAdminRefundRequestAction`, `listAdminPlatformRolesAction`, `assignPlatformRoleAction`, `revokePlatformRoleAction`, and `getAdminSecurityMonitoringAction`.
  - `app/admin/components/admin-payments-shipments-panels.tsx`: Added `AdminPaymentsRefundsPanel` and `AdminShipmentsPanel`.
  - `app/admin/components/admin-security-roles-panel.tsx`: Added `AdminSecurityRolesPanel`.
  - `app/admin/admin-dashboard-view.tsx`: Dedicated `portal-shell--admin` Governance Console with 5 grouped nav categories (including previously unreachable `users`, plus `payments`, `shipments`, `security`), breadcrumbs, and `WorkspaceSwitcher`.

### C. Server-Side Authorization & RBAC Hardening
- `actions/notifications.ts`: Guarded `processNotificationOutboxAction` with `assertPlatformPermission(["notifications.manage", "platform.admin"])`.
- `actions/fulfilment.ts`: Guarded `getShopDeliverySettingsAction(shopId)` with `assertShopMember(shopId)`, and added `assertAuthorizedFulfilmentMember` requiring `owner` / `manager` or explicit shop permissions across `updateShopDeliverySettingsAction`, `createShipmentAction`, `dispatchShipmentAction`, `updateShipmentStatusAction`, and `verifyDeliveryPasscodeAction`.
- `actions/orders.ts`: Updated `assertShopOrderStaff(shopId, mode)` (`read` / `write` / `collect`) to enforce `owner` / `manager` or explicit `orders.*` permissions on active non-revoked members; added `revokedAt: null` and `orders.manage` / `orders.update_status` checks in `requestOrderCancellationAction` and `openOrderDisputeAction`. Updated `tests/security/module13-security-hardening.test.ts` POINT 16 actor role from `'staff'` to `'manager'`.
- `actions/subscriptions.ts`: Restricted `submitManualSettlementAction` to `owner` or `manager` roles (`ForbiddenError`).
- `app/api/subscriptions/process-renewals/route.ts`: Fixed `"platform_admin"` typo; enforces `validateAdminAccess` + `"super_admin" | "platform.admin" | "finance_admin"`.
- `actions/inventory.ts`: Upgraded `updateCatalogueInventoryPolicyAction` to `assertPlatformPermission("platform.settings.manage")`.

---

## 5. Verification Matrix & Exact Post-Edit Results

### A. Static & Build Checks
- `tsc --noEmit`: Passed (`exit 0`, run with workspace `--typeRoots "04-development\Swarna-Setu\node_modules\@types"` to avoid parent-directory `@types` resolution outside the workspace).
- `eslint .` (`npm run lint`): Passed (`exit 0`).
- `next build`: Passed (`21/21` static + dynamic routes built prior to starting the production server; only test/doc files touched afterward).

### B. Automated Vitest Suites (Post-Final-Edit Run: `15 test files passed (15)`, `220 tests passed (220)`)
- `tests/security/three-portal-separation.test.ts`: **5 passed** (route classification, X-Robots-Tag, and unauthorized portal / cross-shop action blocking).
- `tests/security/module13-security-hardening.test.ts`: **25 passed**.
- `tests/security/pre-launch-readiness.test.ts`: **10 passed**.
- `tests/auth/google-oauth.test.ts`: **15 passed**.
- `tests/auth/session.test.ts`: **23 passed**.
- `tests/auth/action-auth.test.ts`: **12 passed**.
- `tests/database/mvp-workflows.test.ts`: **5 passed**.
- `tests/orders/module09-orders-fulfilment.test.ts`: **10 passed**.
- `tests/fulfilment/module09b-home-delivery.test.ts`: **12 passed**.
- `tests/admin/module08-admin-governance.test.ts`: **13 passed**.
- `tests/engagement/module07-engagement-e2e.test.ts`: **23 passed**.
- `tests/catalogue/module05b-catalogue-inventory.test.ts`: **11 passed**.
- `tests/subscriptions/module11-subscriptions.test.ts`: **20 passed**.
- `tests/seo/seo-unit.test.ts`: **20 passed**.
- `tests/discovery/discovery-unit.test.ts`: **16 passed**.
- Filtered Direct Buy unit policy run (`tests/catalogue/direct-buy.test.ts -t "Direct Buy purchasing policy resolution"`): **8 passed | 10 skipped (18)** (live-DB integration cases skipped in filtered run; see Section 6).

### C. Live HTTP Verification (`http://localhost:3000`, `ALL_THREE_PORTAL_LIVE_HTTP_CHECKS_PASSED`)
- Health endpoint `/api/health`: `HTTP 200`, `{"status":"healthy","database":"connected"}`.
- Public login entry points: `/customer/login`, `/seller/login`, `/admin/login` all return `HTTP 200`.
- Unauthenticated direct-access middleware guards (`HTTP 307` preserving full `returnUrl`):
  - `/customer/account` -> `/customer/login?returnUrl=%2Fcustomer%2Faccount`
  - `/checkout?mode=cart` -> `/customer/login?returnUrl=%2Fcheckout%3Fmode%3Dcart`
  - `/seller/dashboard` -> `/seller/login?returnUrl=%2Fseller%2Fdashboard`
  - `/seller/onboarding` -> `/seller/login?returnUrl=%2Fseller%2Fonboarding`
  - `/admin/dashboard` -> `/admin/login?returnUrl=%2Fadmin%2Fdashboard`
- Separate ephemeral Customer, Seller, and Admin accounts provisioned via Supabase Auth SSR cookies rendered distinct `.portal-shell--customer`, `.portal-shell--seller`, and `.portal-shell--admin` shells respectively and confirmed cross-portal blocking (Customer blocked from `/seller` & `/admin`; Seller blocked from `/admin`).

---

## 6. Known / Pre-Existing Non-Blocking Issues
1. **Analytics DB Check Constraint (`chk_analytics_event_name`)**: During live-DB workflow tests and SSR page visits, `public.analytics_events` rejects newer Module D event names (`customer_registered`, `order_collect_created`, `order_created`, `page_view`) at the DB check constraint level; `trackAnalyticsEvent` catches and logs the failure without blocking user checkout, navigation, or registration flows. Resolving event persistence for these names requires an approved future schema migration.
2. **Direct Buy Live-DB Test Setup (`tests/catalogue/direct-buy.test.ts`)**: Unfiltered runs fail in live-DB `beforeAll` on `profiles_id_fkey` because the fixture inserts `db.profile.createMany` without prerequisite `auth.users` rows. Unit policy resolution (`8 passed`) runs independently.
3. **Manual Interactive Browser QA**: Live HTTP verification confirmed SSR HTML structure, shell isolation, HTTP status codes, and cross-portal redirects; visual mobile/desktop drawer ergonomics across viewport breakpoints should additionally be spot-checked interactively in a desktop/mobile browser.
