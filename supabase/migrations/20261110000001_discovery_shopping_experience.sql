-- =============================================================================
-- Migration: 20261110000001_discovery_shopping_experience.sql
-- Module: 06 — Discovery, Search & Shopping Experience
-- Date: 2026-11-10
-- Description:
--   1. Creates `public.customer_wishlist_items` for persistent authenticated
--      customer wishlists with strict unique `(user_id, product_id)` constraint,
--      owner-only RLS isolation, and zero anonymous access.
--   2. Creates `public.customer_recently_viewed` for persistent authenticated
--      customer product browsing history with `(user_id, viewed_at DESC)`
--      ordering and strict owner-only privacy.
--   3. Adds supporting discovery indexes on `public.products` and
--      `public.product_price_snapshots` for server-side sorting & pagination.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. CUSTOMER WISHLIST ITEMS (`public.customer_wishlist_items`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_wishlist_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_customer_wishlist_items_user_product UNIQUE (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_wishlist_items_user_created
    ON public.customer_wishlist_items (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_wishlist_items_product
    ON public.customer_wishlist_items (product_id);

ALTER TABLE public.customer_wishlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_wishlist_items FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.customer_wishlist_items FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.customer_wishlist_items FROM authenticated, anon;
GRANT SELECT ON public.customer_wishlist_items TO authenticated;

DROP POLICY IF EXISTS "customer_wishlist_items_owner_read" ON public.customer_wishlist_items;
CREATE POLICY "customer_wishlist_items_owner_read" ON public.customer_wishlist_items
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 2. CUSTOMER RECENTLY VIEWED (`public.customer_recently_viewed`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_recently_viewed (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    viewed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_customer_recently_viewed_user_product UNIQUE (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_recently_viewed_user_viewed
    ON public.customer_recently_viewed (user_id, viewed_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_recently_viewed_product
    ON public.customer_recently_viewed (product_id);

ALTER TABLE public.customer_recently_viewed ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_recently_viewed FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.customer_recently_viewed FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.customer_recently_viewed FROM authenticated, anon;
GRANT SELECT ON public.customer_recently_viewed TO authenticated;

DROP POLICY IF EXISTS "customer_recently_viewed_owner_read" ON public.customer_recently_viewed;
CREATE POLICY "customer_recently_viewed_owner_read" ON public.customer_recently_viewed
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 3. DISCOVERY & CATALOGUE PERFORMANCE INDEXES
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_status_published_created
    ON public.products (status, published_at DESC NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_status_gross_weight
    ON public.products (status, gross_weight);

CREATE INDEX IF NOT EXISTS idx_price_snapshots_product_current_total
    ON public.product_price_snapshots (product_id, is_current, estimated_total);

