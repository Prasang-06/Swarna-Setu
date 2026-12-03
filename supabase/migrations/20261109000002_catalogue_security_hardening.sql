-- =============================================================================
-- Migration: 20261109000002_catalogue_security_hardening.sql
-- Module: Catalogue Security Hardening & Customer Enquiry Scaffolding
-- Date: 2026-11-09
-- Description:
--   1. Enforces fail-closed database authorization for direct client requests.
--   2. Prevents public data leakage of internal pricing and private metadata.
--   3. Introduces safe public projection view for catalogue items.
--   4. Adds tenant-isolated customer enquiry and custom design request table.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. HARDEN CATALOGUE DIRECT MUTATION PRIVILEGES
-- -----------------------------------------------------------------------------
-- Revoke direct table mutation privileges from client roles.
-- All mutations must flow through trusted Server Actions enforcing operational auth.
REVOKE INSERT, UPDATE, DELETE ON public.products FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.product_images FROM authenticated, anon;

-- Drop overly permissive member mutation policies
DROP POLICY IF EXISTS "products_shop_insert" ON public.products;
DROP POLICY IF EXISTS "products_shop_update" ON public.products;
DROP POLICY IF EXISTS "products_shop_delete" ON public.products;

DROP POLICY IF EXISTS "product_images_shop_insert" ON public.product_images;
DROP POLICY IF EXISTS "product_images_shop_update" ON public.product_images;
DROP POLICY IF EXISTS "product_images_shop_delete" ON public.product_images;

-- -----------------------------------------------------------------------------
-- 2. PREVENT PUBLIC DATA LEAKAGE ON PRODUCTS
-- -----------------------------------------------------------------------------
-- Drop direct public table read policy that exposed internal pricing & metadata
DROP POLICY IF EXISTS "products_public_read" ON public.products;
REVOKE SELECT ON public.products FROM anon;

-- Recreate strict showroom member read policy
DROP POLICY IF EXISTS "products_shop_read" ON public.products;
CREATE POLICY "products_shop_read" ON public.products
    FOR SELECT TO authenticated
    USING (public.is_shop_member(shop_id));

-- -----------------------------------------------------------------------------
-- 3. SAFE PUBLIC CATALOGUE PROJECTION VIEW
-- -----------------------------------------------------------------------------
-- Exposes ONLY non-sensitive, public-facing catalogue fields.
-- Strictly excludes pricing JSONB and metadata JSONB to prevent data leaks.
CREATE OR REPLACE VIEW public.public_catalogue_items AS
SELECT 
    p.id,
    p.shop_id,
    p.category_id,
    p.title,
    p.slug,
    p.description,
    p.sku,
    p.gross_weight,
    p.net_weight,
    p.status,
    p.availability_status,
    p.created_at,
    p.updated_at
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
WHERE p.status = 'active'
  AND s.selling_status = 'active';

GRANT SELECT ON public.public_catalogue_items TO authenticated, anon;

-- -----------------------------------------------------------------------------
-- 4. CUSTOMER ENQUIRIES & CUSTOM DESIGN REQUESTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.enquiries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    customer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT,
    enquiry_type TEXT NOT NULL DEFAULT 'product_enquiry',
    status TEXT NOT NULL DEFAULT 'pending',
    message TEXT NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_enquiry_type CHECK (enquiry_type IN ('product_enquiry', 'custom_design')),
    CONSTRAINT chk_enquiry_status CHECK (status IN ('pending', 'in_review', 'quoted', 'closed'))
);

CREATE INDEX IF NOT EXISTS idx_enquiries_shop_id ON public.enquiries(shop_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_customer_id ON public.enquiries(customer_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_product_id ON public.enquiries(product_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_status ON public.enquiries(status);

ALTER TABLE public.enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enquiries FORCE ROW LEVEL SECURITY;

-- Customer can read own submitted enquiries
CREATE POLICY "enquiries_customer_read" ON public.enquiries
    FOR SELECT TO authenticated
    USING (customer_id = auth.uid());

-- Showroom member can read enquiries for their showroom
CREATE POLICY "enquiries_shop_read" ON public.enquiries
    FOR SELECT TO authenticated
    USING (public.is_shop_member(shop_id));

-- Direct mutations revoked; handled via trusted Server Actions
REVOKE INSERT, UPDATE, DELETE ON public.enquiries FROM authenticated, anon;

