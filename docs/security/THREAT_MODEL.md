# AURIVON — THREAT MODEL (STRIDE)
**Version:** 1.0.0  
**Brand Identity:** AURIVON High-Value Multi-Vendor Jewellery Marketplace  
**Scope:** Core Architecture, Authentication, Multi-Tenancy, Commerce & Fulfilment  

---

## 1. System Overview & Assets at Risk

AURIVON handles high-value luxury jewellery transactions, verified jeweller onboarding, bullion-linked pricing, customized bridal enquiries, and showroom pickups. The primary assets at risk include:

1. **Financial & Transaction Integrity**: Order values, payment capture events, bullion calculations, and escrow settlements.
2. **Jeweller & Customer Privacy (PII)**: Customer names, physical pickup passcodes, showroom revenue, and phone/email details.
3. **Showroom Brand Identity & Moderation**: Verified showroom status, active product catalogue, and storefront reputation.
4. **Platform Governance**: Audit logs, admin access roles, and platform settings.

---

## 2. Threat Analysis (STRIDE Matrix)

### 2.1 Spoofing Identity
| Threat | Target | Mitigation Implemented |
|---|---|---|
| Attacker assumes identity of a customer or showroom staff | Auth Sessions / API Endpoints | Supabase Auth JWT cookies; strict server-side validation via `assertAuthenticatedUser()`. Profile account status (`accountStatus === 'active'`) enforced on all Server Actions. |
| Forged Webhook notifications simulating payment capture | `/api/payments/webhook` | HMAC-SHA256 signature verification over raw body bytes with `crypto.timingSafeEqual`. |
| Cross-tenant impersonation (Jeweller A posing as Jeweller B) | Showroom mutation actions | `assertShopMember(targetShopId)` validates user membership in the target showroom before any data retrieval or mutation. |

### 2.2 Tampering with Data
| Threat | Target | Mitigation Implemented |
|---|---|---|
| Direct modification of order status via client API | PostgreSQL `orders` table | Trigger `trg_orders_client_insert_guard` prevents client insertions of non-pending orders; RLS policy forbids client updates to order payment status. |
| Jeweller self-verifies their showroom or changes selling status | PostgreSQL `shops` table | Trigger `trg_prevent_client_shop_status_tampering` strictly blocks showroom owners and staff from modifying verification or selling status. |
| Modification or deletion of audit logs | PostgreSQL `audit_logs` table | Trigger `trg_audit_logs_no_update` forbids any `UPDATE` or `DELETE` on `audit_logs`. Table grants for `TRUNCATE, DELETE, UPDATE` are revoked from client roles. |
| Manipulation of product inventory quantities | PostgreSQL `product_inventory` table | Concurrency-safe updates via Prisma transactions; `quantity_available` is an immutable PostgreSQL generated column (`quantity_on_hand - quantity_reserved`). |

### 2.3 Repudiation
| Threat | Target | Mitigation Implemented |
|---|---|---|
| Admin or jeweller denies performing sensitive action | Administrative & Catalogue mutations | Append-only `audit_logs` record `actor_id`, `actor_role`, `action`, `entity_type`, `before_state`, `after_state`, and `request_id`. |
| Customer claims order was not collected in showroom | Order collection handover | Single-use collection passcodes (`CLP-XXXX-XXXX`) must be verified at the counter; status transition to `completed` records timestamp and staff actor ID. |

### 2.4 Information Disclosure
| Threat | Target | Mitigation Implemented |
|---|---|---|
| Harvesting customer PII via direct PostgREST enumeration | Supabase PostgREST `profiles` | RLS policy `profiles_select_strict` denies anonymous access; authenticated users can only view their own profile or users with whom they share an active showroom context. |
| Cross-tenant leakage of showroom analytics or orders | Analytics & Orders APIs | Shop-scoped queries (`where: { shopId }`); RLS `FORCE ROW LEVEL SECURITY` active; tenant boundary assertions in Server Actions. |
| Private KYC document exposure | KYC Storage Bucket | Private Supabase Storage bucket; accessed exclusively through authenticated server routes validating `validateAdminAccess()` or verified shop ownership. |
| Secret leakage via preview notifications | Customer/Jeweller Notifications | Notification dispatch creates `safe_preview` strings stripping sensitive financial, auth, and credential tokens. |

### 2.5 Denial of Service (DoS)
| Threat | Target | Mitigation Implemented |
|---|---|---|
| Flooding public analytics endpoint with bogus events | `/api/analytics/track` | In-memory sliding-window rate limiter (`checkRateLimit`) restricted to 60 events/minute per IP; returns HTTP 429 when threshold exceeded. |
| Resource exhaustion via unbounded pagination parameters | Listing and search APIs | `clampPaginationParams` strictly clamps pagination limits between 1 and 100 (`MAX_PAGE_SIZE = 100`). |
| Database connection exhaustion | PostgreSQL pool | Connection pooling via Supabase / Prisma connection pool limits; health probe `/api/health` monitors database connectivity and latency. |

### 2.6 Elevation of Privilege
| Threat | Target | Mitigation Implemented |
|---|---|---|
| Staff member performing owner-only actions (inviting staff, changing bank details) | Team & Shop actions | `assertShopOwner(shopId)` and `assertOperationPermission(shopId, code)` fail closed. Baseline non-owner permissions are strictly read-only. |
| Standard jeweller assigning platform administrator roles | Platform governance | Table privileges for `platform_role_assignments` and `platform_permissions` are revoked from `anon` and `authenticated`. Triggers reject non-admin assignments. |
| Stored SVG Cross-Site Scripting (XSS) via media uploads | Media storage & rendering | SVG uploads are prohibited (`UNSUPPORTED_MIME`); binary magic bytes are verified (JPEG, PNG, WebP only). `X-Content-Type-Options: nosniff` header enforced. |
| CSV Formula Injection (DDE attacks) | Analytics CSV exports | `sanitizeCsvCell` automatically neutralizes formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`) by prepending `'`. |
