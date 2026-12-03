-- =============================================================================
-- AURIVON — MODULE 12: ANALYTICS & BUSINESS INTELLIGENCE
-- Migration: 20261116000001_analytics_business_intelligence.sql
--
-- Capabilities:
-- 1. Creates `analytics_events` for prospective engagement tracking (views, compares, searches).
-- 2. Performance indexes supporting date-range aggregation and tenant isolation.
-- 3. Row-Level Security (RLS) enforcing strict shop boundaries and admin governance.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ANALYTICS EVENTS (PROSPECTIVE TRACKING)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.analytics_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_name TEXT NOT NULL,
    shop_id UUID REFERENCES public.shops(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
    category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    session_id TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_analytics_event_name CHECK (
        event_name IN (
            'product_view',
            'product_compare',
            'category_view',
            'shop_view',
            'search_query',
            'wishlist_add',
            'enquiry_initiated',
            'quotation_viewed'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_shop_time
    ON public.analytics_events (shop_id, event_name, created_at);

CREATE INDEX IF NOT EXISTS idx_analytics_events_prod_time
    ON public.analytics_events (product_id, event_name, created_at);

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_time
    ON public.analytics_events (event_name, created_at);

CREATE INDEX IF NOT EXISTS idx_analytics_events_dedup
    ON public.analytics_events (event_name, product_id, session_id, created_at);

-- -----------------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY (RLS) POLICIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events FORCE ROW LEVEL SECURITY;

-- Shop Members Read Policy: Members can only read events belonging to their own showroom
DROP POLICY IF EXISTS "analytics_events_member_read" ON public.analytics_events;
CREATE POLICY "analytics_events_member_read" ON public.analytics_events
    FOR SELECT TO authenticated
    USING (
        shop_id IS NOT NULL AND
        auth.uid() IN (
            SELECT user_id FROM public.shop_memberships
            WHERE shop_id = analytics_events.shop_id AND status = 'active'
        )
    );

-- Insert Policy: Authenticated users and anon can record safe tracking events
DROP POLICY IF EXISTS "analytics_events_insert" ON public.analytics_events;
CREATE POLICY "analytics_events_insert" ON public.analytics_events
    FOR INSERT TO authenticated, anon
    WITH CHECK (true);

-- Grant privileges
GRANT SELECT, INSERT ON public.analytics_events TO authenticated;
GRANT INSERT ON public.analytics_events TO anon;
