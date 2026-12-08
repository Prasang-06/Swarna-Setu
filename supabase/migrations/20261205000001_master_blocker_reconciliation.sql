-- ============================================================================
-- AURIVON — MASTER PRODUCTION BLOCKER RECONCILIATION MIGRATION
-- Forward-only, idempotent SQL migration:
--   1. Expand `public.analytics_events.chk_analytics_event_name` to allow all
--      events defined in `ALLOWED_ANALYTICS_EVENTS` (`lib/analytics/events.ts`),
--      fixing silent 23514 check-constraint failures across checkout/order/auth
--      analytics tracking.
--   2. Seed `strategy_admin` (CSO) and `marketing_admin` (CMO) department head
--      role permissions in `public.platform_role_permissions` alongside
--      existing CEO/CTO/CFO/COO/Ops/Support/Moderation/Verification roles.
--   3. Safely backfill missing human-readable migration names in
--      `supabase_migrations.schema_migrations` where previously blank.
-- ============================================================================

--------------------------------------------------------------------------------
-- 1. ANALYTICS CHECK CONSTRAINT PARITY (`chk_analytics_event_name`)
--------------------------------------------------------------------------------

ALTER TABLE public.analytics_events
    DROP CONSTRAINT IF EXISTS chk_analytics_event_name;

ALTER TABLE public.analytics_events
    ADD CONSTRAINT chk_analytics_event_name CHECK (
        event_name = ANY (ARRAY[
            'page_view'::text,
            'product_view'::text,
            'product_compare'::text,
            'category_view'::text,
            'shop_view'::text,
            'search_query'::text,
            'wishlist_add'::text,
            'add_to_cart'::text,
            'begin_checkout'::text,
            'quotation_viewed'::text,
            'enquiry_initiated'::text,
            'custom_request_submitted'::text,
            'quotation_issued'::text,
            'quotation_accepted'::text,
            'order_created'::text,
            'order_confirmed'::text,
            'order_collect_created'::text,
            'order_deliver_created'::text,
            'order_completed'::text,
            'payment_verified'::text,
            'customer_registered'::text,
            'seller_registered'::text,
            'seller_onboarding_completed'::text,
            'storefront_published'::text,
            'product_published'::text,
            'subscription_activated'::text
        ])
    );

--------------------------------------------------------------------------------
-- 2. COMPLETE SIX-MEMBER LEADERSHIP ROLE PERMISSION MAPPINGS (CSO & CMO)
--------------------------------------------------------------------------------

-- CSO (`strategy_admin` — Strategy Department Head)
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'strategy_admin', id
FROM public.platform_permissions
WHERE code IN (
    'department.strategy.read',
    'department.strategy.manage',
    'analytics.read',
    'analytics.platform.read',
    'analytics.export',
    'shops.read',
    'subscriptions.read',
    'reports.read',
    'audit.read'
)
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- CMO (`marketing_admin` — Marketing Department Head)
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'marketing_admin', id
FROM public.platform_permissions
WHERE code IN (
    'department.marketing.read',
    'department.marketing.manage',
    'analytics.read',
    'analytics.platform.read',
    'analytics.export',
    'notifications.read',
    'notifications.manage',
    'shops.read',
    'reports.read',
    'audit.read'
)
ON CONFLICT (role_code, permission_id) DO NOTHING;

--------------------------------------------------------------------------------
-- 3. BACKFILL MISSING MIGRATION LEDGER METADATA NAMES (IDEMPOTENT)
--------------------------------------------------------------------------------

DO $$
BEGIN
    IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
        UPDATE supabase_migrations.schema_migrations
        SET name = 'notifications_communication_architecture'
        WHERE version = '20261114000001' AND (name IS NULL OR name = '');

        UPDATE supabase_migrations.schema_migrations
        SET name = 'subscriptions_monetisation_architecture'
        WHERE version = '20261115000001' AND (name IS NULL OR name = '');

        UPDATE supabase_migrations.schema_migrations
        SET name = 'analytics_business_intelligence'
        WHERE version = '20261116000001' AND (name IS NULL OR name = '');

        UPDATE supabase_migrations.schema_migrations
        SET name = 'module13_security_performance_hardening'
        WHERE version = '20261117000001' AND (name IS NULL OR name = '');

        UPDATE supabase_migrations.schema_migrations
        SET name = 'module09b_home_delivery_fulfilment'
        WHERE version = '20261118000001' AND (name IS NULL OR name = '');

        UPDATE supabase_migrations.schema_migrations
        SET name = 'founder_authority_departments'
        WHERE version = '20261204000001' AND (name IS NULL OR name = '');
    END IF;
END $$;
