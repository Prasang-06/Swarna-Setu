-- =============================================================================
-- Migration: 20261109000001_catalogue_foundation.sql
-- Module: Catalogue Foundation & Tenant-Isolated Digital Asset Scaffolding
-- Date: 2026-11-09
-- Description:
--   Establishes the core database schema for independent jeweller product
--   catalogues and multi-photo digital asset references. Enforces strict
--   Row-Level Security (RLS) to guarantee multi-tenant showroom isolation.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PRODUCTS TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    slug TEXT,
    description TEXT,
    sku TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    availability_status TEXT NOT NULL DEFAULT 'available',
    gross_weight NUMERIC(10, 3),
    net_weight NUMERIC(10, 3),
    attributes JSONB DEFAULT '{}'::jsonb,
    pricing JSONB DEFAULT '{}'::jsonb,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_gross_weight_positive CHECK (gross_weight IS NULL OR gross_weight > 0),
    CONSTRAINT chk_net_weight_positive CHECK (net_weight IS NULL OR net_weight > 0)
);

CREATE INDEX IF NOT EXISTS idx_products_shop_id ON public.products(shop_id);
CREATE INDEX IF NOT EXISTS idx_products_category_id ON public.products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_status ON public.products(status);
CREATE INDEX IF NOT EXISTS idx_products_slug ON public.products(slug);

-- -----------------------------------------------------------------------------
-- 2. PRODUCT IMAGES TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    storage_path TEXT NOT NULL,
    alt_text TEXT,
    sort_order INT NOT NULL DEFAULT 0,
    is_primary BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON public.product_images(product_id);
CREATE INDEX IF NOT EXISTS idx_product_images_sort_order ON public.product_images(product_id, sort_order);

-- -----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS) ENFORCEMENT
-- -----------------------------------------------------------------------------
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products FORCE ROW LEVEL SECURITY;

ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images FORCE ROW LEVEL SECURITY;

-- Policy: Products Public Read (Active products from active shops only)
CREATE POLICY "products_public_read" ON public.products
    FOR SELECT
    USING (
        status = 'active'
        AND EXISTS (
            SELECT 1 FROM public.shops s
            WHERE s.id = products.shop_id
              AND s.selling_status = 'active'
        )
    );

-- Policy: Products Showroom Member Read (Read all shop products including drafts)
CREATE POLICY "products_shop_read" ON public.products
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.shop_memberships sm
            WHERE sm.shop_id = products.shop_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    );

-- Policy: Products Showroom Member Insert
CREATE POLICY "products_shop_insert" ON public.products
    FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.shop_memberships sm
            WHERE sm.shop_id = products.shop_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    );

-- Policy: Products Showroom Member Update
CREATE POLICY "products_shop_update" ON public.products
    FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM public.shop_memberships sm
            WHERE sm.shop_id = products.shop_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.shop_memberships sm
            WHERE sm.shop_id = products.shop_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    );

-- Policy: Products Showroom Member Delete
CREATE POLICY "products_shop_delete" ON public.products
    FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM public.shop_memberships sm
            WHERE sm.shop_id = products.shop_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    );

-- Policy: Product Images Public Read (Linked to actively visible products)
CREATE POLICY "product_images_public_read" ON public.product_images
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.shops s ON s.id = p.shop_id
            WHERE p.id = product_images.product_id
              AND p.status = 'active'
              AND s.selling_status = 'active'
        )
    );

-- Policy: Product Images Showroom Member Read
CREATE POLICY "product_images_shop_read" ON public.product_images
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.shop_memberships sm ON sm.shop_id = p.shop_id
            WHERE p.id = product_images.product_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    );

-- Policy: Product Images Showroom Member Write (Insert/Update/Delete)
CREATE POLICY "product_images_shop_insert" ON public.product_images
    FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.shop_memberships sm ON sm.shop_id = p.shop_id
            WHERE p.id = product_images.product_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    );

CREATE POLICY "product_images_shop_update" ON public.product_images
    FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.shop_memberships sm ON sm.shop_id = p.shop_id
            WHERE p.id = product_images.product_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.shop_memberships sm ON sm.shop_id = p.shop_id
            WHERE p.id = product_images.product_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    );

CREATE POLICY "product_images_shop_delete" ON public.product_images
    FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.shop_memberships sm ON sm.shop_id = p.shop_id
            WHERE p.id = product_images.product_id
              AND sm.user_id = auth.uid()
              AND sm.status = 'active'
        )
    );

