-- =============================================================================
-- Migration: 20261109000005_storefront_profile_config.sql
-- Module: 04B — Storefront Profile, Branding Media & Weekly Operating Hours
-- Date: 2026-11-09
-- Description:
--   1. Extends `public.shops` with persistent storefront branding fields
--      (`logo_url`, `logo_object_path`, `banner_url`, `banner_object_path`)
--      with tenant-prefix path invariants.
--   2. Adds normalized `public.shop_operating_hours` (Monday–Sunday) enforcing
--      24h HH:mm formats, open/closed invariants, and close_time > open_time.
--   3. Seeds `shop.profile.edit` permission and enforces fail-closed RLS /
--      trigger guards preventing unauthorized staff edits, cross-shop writes,
--      status self-activation, or unapproved slug mutation (Decision 17 Open).
--   4. Provisions public Supabase Storage bucket `public-jewellery-media`
--      (`public: true`, max size strictly below 5 MB) separated cleanly from
--      `private-kyc-documents`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SELF-CONTAINED UPDATED_AT HELPER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_shop_profile_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 2. EXTEND `public.shops` WITH STOREFRONT BRANDING COLUMNS
-- -----------------------------------------------------------------------------
ALTER TABLE public.shops
    ADD COLUMN IF NOT EXISTS logo_url TEXT,
    ADD COLUMN IF NOT EXISTS logo_object_path TEXT,
    ADD COLUMN IF NOT EXISTS banner_url TEXT,
    ADD COLUMN IF NOT EXISTS banner_object_path TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_shops_logo_object_path_tenant'
    ) THEN
        ALTER TABLE public.shops
            ADD CONSTRAINT chk_shops_logo_object_path_tenant CHECK (
                logo_object_path IS NULL OR (
                    logo_object_path ~ ('^shops/' || id::text || '/branding/logo-[a-zA-Z0-9_-]{8,64}\.(jpg|png|webp)$')
                )
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_shops_banner_object_path_tenant'
    ) THEN
        ALTER TABLE public.shops
            ADD CONSTRAINT chk_shops_banner_object_path_tenant CHECK (
                banner_object_path IS NULL OR (
                    banner_object_path ~ ('^shops/' || id::text || '/branding/banner-[a-zA-Z0-9_-]{8,64}\.(jpg|png|webp)$')
                )
            );
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. STRUCTURED WEEKLY OPERATING HOURS TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_operating_hours (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    day_of_week TEXT NOT NULL,
    day_order SMALLINT NOT NULL,
    is_open BOOLEAN NOT NULL DEFAULT true,
    open_time TEXT,
    close_time TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT uq_shop_operating_hours_day UNIQUE (shop_id, day_of_week),
    CONSTRAINT uq_shop_operating_hours_order UNIQUE (shop_id, day_order),
    CONSTRAINT chk_soh_day_pair CHECK (
        (day_of_week = 'monday' AND day_order = 1) OR
        (day_of_week = 'tuesday' AND day_order = 2) OR
        (day_of_week = 'wednesday' AND day_order = 3) OR
        (day_of_week = 'thursday' AND day_order = 4) OR
        (day_of_week = 'friday' AND day_order = 5) OR
        (day_of_week = 'saturday' AND day_order = 6) OR
        (day_of_week = 'sunday' AND day_order = 7)
    ),
    CONSTRAINT chk_soh_time_format CHECK (
        (open_time IS NULL OR open_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
        AND (close_time IS NULL OR close_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    ),
    CONSTRAINT chk_soh_open_closed_consistency CHECK (
        (is_open = false AND open_time IS NULL AND close_time IS NULL)
        OR (is_open = true AND open_time IS NOT NULL AND close_time IS NOT NULL AND close_time > open_time)
    )
);

CREATE INDEX IF NOT EXISTS idx_shop_operating_hours_shop_order
    ON public.shop_operating_hours(shop_id, day_order ASC);

DROP TRIGGER IF EXISTS trg_shop_operating_hours_updated_at ON public.shop_operating_hours;
CREATE TRIGGER trg_shop_operating_hours_updated_at
    BEFORE UPDATE ON public.shop_operating_hours
    FOR EACH ROW EXECUTE FUNCTION public.touch_shop_profile_updated_at();

-- -----------------------------------------------------------------------------
-- 4. RLS, FORCE RLS & CLIENT TAMPER PROTECTION
-- -----------------------------------------------------------------------------
ALTER TABLE public.shop_operating_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_operating_hours FORCE ROW LEVEL SECURITY;

-- Block direct client mutations on operating hours; Server Actions execute
-- atomic validation, permission checks (`shop.profile.edit`), and audit logs.
REVOKE INSERT, UPDATE, DELETE ON public.shop_operating_hours FROM authenticated, anon;
GRANT SELECT ON public.shop_operating_hours TO authenticated, anon;

-- Helper predicate evaluated with SECURITY DEFINER so anonymous visitors can
-- inspect operating hours of active public showrooms without exposing `public.shops`.
CREATE OR REPLACE FUNCTION public.is_active_public_shop(target_shop_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.shops s
        WHERE s.id = target_shop_id
          AND s.selling_status = 'active'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.is_active_public_shop(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_public_shop(UUID) TO authenticated, anon;

DROP POLICY IF EXISTS "shop_operating_hours_anon_public_read" ON public.shop_operating_hours;
CREATE POLICY "shop_operating_hours_anon_public_read" ON public.shop_operating_hours
    FOR SELECT TO anon
    USING (public.is_active_public_shop(shop_id));

DROP POLICY IF EXISTS "shop_operating_hours_auth_read" ON public.shop_operating_hours;
CREATE POLICY "shop_operating_hours_auth_read" ON public.shop_operating_hours
    FOR SELECT TO authenticated
    USING (
        public.is_shop_member(shop_id)
        OR public.has_platform_permission('shops.manage')
        OR public.is_active_public_shop(shop_id)
    );

-- Align direct UPDATE RLS on `public.shops` with `shop.profile.edit` permission
DROP POLICY IF EXISTS "shops_update_owner" ON public.shops;
DROP POLICY IF EXISTS "shops_update_authorized" ON public.shops;
CREATE POLICY "shops_update_authorized" ON public.shops
    FOR UPDATE TO authenticated
    USING (
        public.has_shop_permission(id, 'shop.profile.edit')
        OR public.has_platform_permission('shops.manage')
    )
    WITH CHECK (
        public.has_shop_permission(id, 'shop.profile.edit')
        OR public.has_platform_permission('shops.manage')
    );

-- Extend direct client tampering trigger (SECURITY INVOKER!) to protect
-- verification_status, selling_status, and Decision 17 slug immutability.
CREATE OR REPLACE FUNCTION public.prevent_client_shop_status_tampering()
RETURNS TRIGGER AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon')
       AND NOT public.has_platform_permission('shops.manage')
       AND NOT public.has_platform_permission('shops.verify') THEN
        IF TG_OP = 'INSERT' THEN
            IF NEW.verification_status IS DISTINCT FROM 'not_submitted'
               OR NEW.selling_status IS DISTINCT FROM 'pending' THEN
                RAISE EXCEPTION 'Direct creation of verified or active showroom status is forbidden.';
            END IF;
        ELSIF TG_OP = 'UPDATE' THEN
            IF OLD.verification_status IS DISTINCT FROM NEW.verification_status
               OR OLD.selling_status IS DISTINCT FROM NEW.selling_status THEN
                RAISE EXCEPTION 'Direct modification of showroom verification_status or selling_status is forbidden.';
            END IF;
            IF OLD.slug IS DISTINCT FROM NEW.slug THEN
                RAISE EXCEPTION 'Direct modification of showroom slug is forbidden.';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_client_shop_status_tampering ON public.shops;
CREATE TRIGGER trg_prevent_client_shop_status_tampering
    BEFORE INSERT OR UPDATE ON public.shops
    FOR EACH ROW EXECUTE FUNCTION public.prevent_client_shop_status_tampering();

-- -----------------------------------------------------------------------------
-- 5. SEED `shop.profile.edit` PERMISSION & PROVISION `public-jewellery-media`
-- -----------------------------------------------------------------------------
INSERT INTO public.shop_permissions (code, description) VALUES
    ('shop.profile.edit', 'Edit storefront profile details, branding images, and weekly operating hours')
ON CONFLICT (code) DO NOTHING;

-- Provision public storefront branding bucket (max size strictly < 5 MiB = 5,242,879 bytes)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'buckets'
    ) THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'public-jewellery-media',
            'public-jewellery-media',
            true,
            5242879,
            ARRAY['image/jpeg', 'image/png', 'image/webp']
        )
        ON CONFLICT (id) DO UPDATE SET
            public = true,
            file_size_limit = 5242879,
            allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
    END IF;
END $$;
