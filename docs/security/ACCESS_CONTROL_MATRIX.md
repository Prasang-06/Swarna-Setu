# AURIVON — ACCESS CONTROL MATRIX (RBAC / ABAC)
**Version:** 1.0.0  
**Brand Identity:** AURIVON High-Value Multi-Vendor Jewellery Marketplace  
**Scope:** Permissions, Roles, Tenant Boundaries, and Enforcement Mechanisms  

---

## 1. Roles Taxonomy

| Role Identifier | Role Scope | Description |
|---|---|---|
| `anonymous` | Public Marketplace | Unauthenticated visitors browsing products, public showrooms, categories, and legal pages. |
| `customer` | Authenticated Customer | Individual buyers managing their cart, wishlist, orders, appointments, and custom jewellery requests. |
| `shop_staff` | Showroom Staff (Non-Owner) | Jeweller showroom employee with baseline read-only access (catalogue, inventory, orders). |
| `shop_manager` | Showroom Manager | Jeweller showroom manager holding explicit operational grants assigned by the owner. |
| `shop_owner` | Showroom Owner | Verified showroom proprietor possessing full operational control over showroom catalogue, team, and billing. |
| `platform_admin` | Global Platform Admin | Authorized platform administrators overseeing governance, KYC verification, catalogue moderation, and audit logs. |
| `service_role` | Internal System Daemon | Backend background workers executing webhooks, outbox dispatches, and renewal cycles with elevated system rights. |

---

## 2. Resource Access Control Matrix

| Resource / Action | Anonymous | Customer | Shop Staff | Shop Manager | Shop Owner | Platform Admin | Service Role | Enforcement Mechanism |
|---|---|---|---|---|---|---|---|---|
| **Browse Public Products** | Allow | Allow | Allow | Allow | Allow | Allow | Allow | Public query / Product `status = 'active'` |
| **View Product Media** | Allow | Allow | Allow | Allow | Allow | Allow | Allow | `/api/media/` verifies product & shop active |
| **Track Analytics Event** | Allow | Allow | Allow | Allow | Allow | Allow | Allow | Rate-limited (60/min); DB check constraint |
| **Create Enquiry / Custom Req** | Deny | Allow | Deny | Deny | Deny | Deny | Allow | `assertAuthenticatedUser()`; customer ownership |
| **Submit Order / Checkout** | Deny | Allow | Deny | Deny | Deny | Deny | Allow | `orders_insert_policy` + client insert trigger |
| **View Own Orders** | Deny | Allow | Deny | Deny | Deny | Deny | Allow | `orders_select_policy` (`customer_id = auth.uid()`) |
| **View Showroom Orders** | Deny | Deny | Allow | Allow | Allow | Allow | Allow | `assertShopMember()`; `where: { shopId }` |
| **Confirm Showroom Pickup** | Deny | Deny | Allow | Allow | Allow | Deny | Allow | Passcode verification + `assertShopMember()` |
| **Read Showroom Inventory** | Deny | Deny | Allow | Allow | Allow | Allow | Allow | `assertOperationPermission("inventory.read")` |
| **Update Showroom Inventory** | Deny | Deny | Deny* | Deny* | Allow | Deny | Allow | Explicit grant `inventory.update` required |
| **Create / Update Product** | Deny | Deny | Deny* | Deny* | Allow | Deny | Allow | Explicit grant `catalogue.create`/`update` required |
| **Archive Product** | Deny | Deny | Deny* | Deny* | Allow | Deny | Allow | Explicit grant `catalogue.archive` required |
| **Delete Draft Product** | Deny | Deny | Deny* | Deny* | Allow | Deny | Allow | Zero references + `catalogue.archive` permission |
| **Upload Product Media** | Deny | Deny | Deny* | Deny* | Allow | Deny | Allow | Tenant namespace check + magic bytes validation |
| **Delete Product Media** | Deny | Deny | Deny* | Deny* | Allow | Deny | Allow | IDOR prevention (`product.shopId == shopId`) |
| **Invite Staff to Showroom** | Deny | Deny | Deny | Deny | Allow | Deny | Allow | `assertShopOwner()` strictly required |
| **Subscribe to Plan** | Deny | Deny | Deny | Deny | Allow | Deny | Allow | `assertShopOwner()`; active plans only |
| **Cancel Subscription** | Deny | Deny | Deny | Deny | Allow | Deny | Allow | `assertShopOwner()`; non-destructive status update |
| **View Showroom Analytics** | Deny | Deny | Deny* | Deny* | Allow | Allow | Allow | `assertShopMember()`; tenant isolation filter |
| **Export Showroom CSV** | Deny | Deny | Deny* | Deny* | Allow | Allow | Allow | Formula injection sanitation + tenant boundary |
| **Verify Showroom (KYC)** | Deny | Deny | Deny | Deny | Deny | Allow | Allow | Platform permission `shops.verify` |
| **Moderate Listing** | Deny | Deny | Deny | Deny | Deny | Allow | Allow | Platform permission `catalogue.moderate` |
| **View Audit Logs** | Deny | Deny | Deny | Deny | Deny | Allow | Allow | Append-only trigger; `audit_logs_select_admin` |
| **Mutate Platform Settings** | Deny | Deny | Deny | Deny | Deny | Allow | Allow | Platform permission `platform.admin` |

*\*Note: Non-owner staff/managers require an explicit active grant row in `shop_membership_permissions` for all mutation, pricing, and administrative operations.*

---

## 3. Account Status Lifecycle Enforcement

Every user session has an associated `accountStatus` in the `profiles` table:

1. **`active`**: Permitted full access aligned with granted roles.
2. **`pending`**: Read-only baseline access; forbidden from creating showrooms or executing transactions.
3. **`suspended`**: Fail-closed rejection (`ForbiddenError`) across all Server Actions, private API routes, and mutation endpoints.
4. **`deactivated`**: Blocked from authentication and resource retrieval.
