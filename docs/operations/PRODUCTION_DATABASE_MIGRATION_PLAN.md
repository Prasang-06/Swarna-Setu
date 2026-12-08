# AURIVON — Production Database Migration Plan

**Database Engine:** PostgreSQL (Hosted Supabase) + Prisma ORM (`prisma/schema.prisma`)  
**Total Forward-Only Migrations:** 21 (`20261106000001` through `20261205000001`)  
**Strict Rule:** Never run `prisma db push --force-reset`, `supabase db reset`, or `DROP SCHEMA public` against staging or production. Always apply forward-only SQL via a **direct session Postgres connection (`DIRECT_URL`)**, never through a PgBouncer transaction pooler (`:6543`).

---

## 1. Pre-Migration Safety Checklist

1. **Take Pre-Migration Snapshot:** Create a manual backup/snapshot in Supabase Dashboard -> Database -> Backups before running any DDL.
2. **Verify Connection String:** Use the direct session Postgres host/port (`DIRECT_URL`, port `5432` or Supabase Session Pooler), **not** transaction pooling mode (`?pgbouncer=true`), so `CREATE INDEX CONCURRENTLY`, transactional DDL locks, and `supabase_migrations.schema_migrations` updates behave safely.
3. **Ensure Maintenance Window / Read-Only Awareness:** Check active connections (`pg_stat_activity`) and confirm no concurrent deployment is modifying `public` tables.

---

## 2. Authoritative Migration Sequence (All 21 Files)

Apply any pending migrations strictly in lexical chronological order from `04-development/Swarna-Setu/supabase/migrations/`:

| # | Migration Filename | Module / Scope | Key Purpose |
| --- | --- | --- | --- |
| 1 | `20261106000001_foundation_schema.sql` | Module 01–03 | Core profiles, shops, `handle_new_user`, base enums & RLS |
| 2 | `20261109000001_catalogue_foundation.sql` | Module 05A | Initial products & catalogue foundation tables |
| 3 | `20261109000002_catalogue_security_hardening.sql` | Module 05A | Catalogue RLS, triggers & security policies |
| 4 | `20261109000003_gold_rate_pricing_engine.sql` | Module 08 | Gold rates, pricing profiles, snapshots & pricing policy |
| 5 | `20261109000004_jeweller_onboarding_kyc.sql` | Module 04A | Onboarding applications, KYC vault & verification triggers |
| 6 | `20261109000005_storefront_profile_config.sql` | Module 04B | Public showroom storefront profiles |
| 7 | `20261109000006_branch_collection_management.sql` | Module 04C | Shop branches & collection handover metadata |
| 8 | `20261109000007_team_rbac_invitations.sql` | Module 04D | Multi-staff memberships, permissions & SHA-256 invitations |
| 9 | `20261109000008_taxonomy_attribute_architecture.sql` | Module 05 | Categories, attribute definitions, options & bindings |
| 10 | `20261109000009_catalogue_inventory_architecture.sql` | Module 05B | Product inventory & append-only `inventory_movements` ledger |
| 11 | `20261110000001_discovery_shopping_experience.sql` | Module 06 | Public search/discovery & wishlist architecture |
| 12 | `20261111000001_customer_engagement_custom_jewellery.sql` | Module 07 | Enquiries, internal notes, custom briefs & quotations |
| 13 | `20261112000001_platform_governance_moderation.sql` | Module 10 | Platform roles, permissions, moderation queues & audit logs |
| 14 | `20261113000001_orders_payments_fulfilment.sql` | Module 09 | Orders, order items, status history, payments, cancellations & disputes |
| 15 | `20261114000001_notifications_communication_architecture.sql` | Module 10B | Notifications, preferences & durable outbox queue |
| 16 | `20261115000001_subscriptions_monetisation_architecture.sql` | Module 11 | Plans, shop subscriptions, invoices & billing webhooks |
| 17 | `20261116000001_analytics_business_intelligence.sql` | Module 12 | `analytics_events` telemetry & BI views |
| 18 | `20261117000001_module13_security_performance_hardening.sql` | Module 13 | RLS hardening, `SECURITY DEFINER` search_path pinning & indexes |
| 19 | `20261118000001_module09b_home_delivery_fulfilment.sql` | Module 09B | Customer addresses, shop delivery settings, shipments & events |
| 20 | `20261204000001_founder_authority_departments.sql` | Governance | Founder & departmental executive roles/permissions |
| 21 | `20261205000001_master_blocker_reconciliation.sql` | Blocker Fix | Expands `chk_analytics_event_name` (26 events), seeds `strategy_admin` & `marketing_admin` permissions, reconciles blank migration ledger `name` values |

---

## 3. Execution & Ledger Reconciliation Procedure

1. **Inspect Existing Hosted Ledger First (Read-Only):**
   ```sql
   SELECT version, name
   FROM supabase_migrations.schema_migrations
   ORDER BY version;
   ```
2. **Apply Pending Migrations Forward-Only:**
   - Using Supabase CLI linked cleanly (`supabase db push` on hosted project, verifying dry-run first) OR executing only missing files via `psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f <file>` followed by inserting/updating their `(version, name)` row in `supabase_migrations.schema_migrations`.
   - Note: `20261205000001_master_blocker_reconciliation.sql` is **idempotent** (`ON CONFLICT DO NOTHING`, safe constraint drop/recreate, blank `name` backfill) and already tested end-to-end with `ON_ERROR_STOP=1` against `supabase_db_Swarna-Setu`.

---

## 4. Mandatory Post-Migration Verification Queries

Run all checks after applying migrations to hosted production:

```sql
-- 1. Confirm all 21 migration versions and non-empty names are present
SELECT COUNT(*) AS migration_count,
       COUNT(*) FILTER (WHERE coalesce(name, '') = '') AS blank_names
FROM supabase_migrations.schema_migrations;
-- Expect: migration_count >= 21, blank_names = 0

-- 2. Confirm 64/64 public tables have RLS enabled & forced
SELECT COUNT(*) AS total_public_tables,
       COUNT(*) FILTER (WHERE relrowsecurity AND relforcerowsecurity) AS forced_rls_tables
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r';
-- Expect: total_public_tables = 64, forced_rls_tables = 64

-- 3. Confirm all SECURITY DEFINER functions pin search_path
SELECT n.nspname, p.proname, p.proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef = true
  AND (p.proconfig IS NULL OR NOT EXISTS (
    SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'
  ));
-- Expect: 0 rows

-- 4. Confirm analytics constraint permits all 26 events
SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = 'public.analytics_events'::regclass
  AND conname = 'chk_analytics_event_name';

-- 5. Confirm CSO (strategy_admin) & CMO (marketing_admin) role permissions exist
SELECT role_code, COUNT(*) AS permission_count
FROM public.platform_role_permissions
WHERE role_code IN ('ceo_super_admin', 'founder_cto', 'strategy_admin', 'finance_admin', 'marketing_admin', 'ops_admin')
GROUP BY role_code
ORDER BY role_code;
```
