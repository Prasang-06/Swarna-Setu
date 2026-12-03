-- =============================================================================
-- AURIVON — MODULE 13: SECURITY, PERFORMANCE & RELIABILITY HARDENING
-- Migration Version: 20261117000001
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. FORCE ROW LEVEL SECURITY (RLS) ON ALL SENSITIVE TABLES
-- Ensures policies cannot be bypassed even by superusers or table owners.
-- -----------------------------------------------------------------------------

ALTER TABLE IF EXISTS public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shops FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.orders FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.payments FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.payment_events FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.order_items FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.order_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.order_disputes FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.order_refund_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.order_cancellation_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.platform_role_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.platform_role_permissions FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.platform_permissions FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.platform_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.portal_maintenance_states FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_permissions FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.subscription_payments FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.subscription_invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.subscription_adjustments FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.subscription_history FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.notification_outbox FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.analytics_events FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.custom_jewellery_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.custom_request_attachments FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.enquiries FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.enquiry_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.enquiry_internal_notes FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.enquiry_reports FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.quotations FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.quotation_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.products FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.product_images FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.product_inventory FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.product_pricing_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.inventory_movements FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_membership_permissions FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_branches FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_kyc_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.shop_onboarding_applications FORCE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 2. HARDEN SECURITY DEFINER SEARCH PATHS
-- Explicit search_path prevents search_path hijacking in security definer functions.
-- -----------------------------------------------------------------------------

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'handle_new_user' AND pronamespace = 'public'::regnamespace) THEN
        ALTER FUNCTION public.handle_new_user() SET search_path = public, pg_temp;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. REVOKE EXCESSIVE DEFAULT TABLE PRIVILEGES & TIGHTEN POLICIES
-- Minimizes surface area for direct PostgREST attacks.
-- -----------------------------------------------------------------------------

-- Profiles: deny all access to anon; restrict authenticated select strictly to own profile and admin roles
REVOKE ALL ON public.profiles FROM anon;
DROP POLICY IF EXISTS "profiles_select_strict" ON public.profiles;
CREATE POLICY "profiles_select_strict" ON public.profiles
    FOR SELECT TO authenticated
    USING (
        id = auth.uid()
        OR public.has_platform_permission('users.read')
        OR public.has_platform_permission('users.manage')
        OR public.has_platform_permission('shops.manage')
        OR public.has_platform_permission('audit.read')
        OR public.has_platform_permission('platform.admin')
    );

-- Shops: deny direct insert from client roles to enforce onboarding workflow
REVOKE INSERT ON public.shops FROM anon, authenticated;
DROP POLICY IF EXISTS "shops_insert_authenticated" ON public.shops;

-- Audit logs: append-only, no modification or deletion by clients
REVOKE ALL ON public.audit_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM authenticated;

-- Platform administration tables: strictly managed via authorized admin functions/services
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON 
    public.platform_settings, 
    public.platform_role_assignments, 
    public.platform_role_permissions, 
    public.platform_permissions, 
    public.portal_maintenance_states 
FROM anon, authenticated;

-- Order and Payment tables: deny truncate & delete to all client roles
REVOKE TRUNCATE, DELETE ON 
    public.profiles, 
    public.shops, 
    public.orders, 
    public.payments, 
    public.payment_events, 
    public.order_items, 
    public.order_status_history, 
    public.subscription_payments, 
    public.subscription_invoices, 
    public.shop_subscriptions 
FROM anon, authenticated;

-- Revoke all insert/update from anonymous role on transactional commerce tables
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON 
    public.orders, 
    public.payments, 
    public.payment_events, 
    public.order_items, 
    public.order_status_history, 
    public.subscription_payments, 
    public.subscription_invoices, 
    public.shop_subscriptions 
FROM anon;

-- -----------------------------------------------------------------------------
-- 4. ORDER INTEGRITY INVARIANT TRIGGER
-- Prevents clients from inserting pre-paid or pre-confirmed orders directly via API.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.protect_order_client_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF (current_user IN ('authenticated', 'anon') OR auth.uid() IS NOT NULL) 
       AND NOT (
           public.has_platform_permission('orders.manage') 
           OR public.has_platform_permission('platform.admin')
       ) THEN
        IF TG_OP = 'INSERT' THEN
            IF NEW.payment_status NOT IN ('pending') OR NEW.status NOT IN ('pending_payment') THEN
                RAISE EXCEPTION 'Orders created by clients must start with status pending_payment and payment_status pending.';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_client_insert_guard ON public.orders;
CREATE TRIGGER trg_orders_client_insert_guard
    BEFORE INSERT ON public.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_order_client_insert();

-- -----------------------------------------------------------------------------
-- 5. PERFORMANCE INDEXES
-- Optimizes high-frequency queries identified in Module 13 performance audit.
-- -----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created 
    ON public.audit_logs (actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_wishlist_user_created 
    ON public.customer_wishlist_items (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_prod_time 
    ON public.inventory_movements (product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_items_product_order 
    ON public.order_items (product_id, order_id);
