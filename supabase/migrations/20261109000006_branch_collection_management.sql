-- =============================================================================
-- Migration: 20261109000006_branch_collection_management.sql
-- Module: 04C — Physical Branch & Collection Counter Management
-- Date: 2026-11-09
-- Description:
--   1. Additively extends `public.shop_branches` with full location metadata
--      (`city`, `state`, `pincode`, GPS `latitude`/`longitude`) and strictly
--      informational `collection_instructions` (aligned with Open Decision 06).
--   2. Adds relational CHECK constraints, updated_at trigger, and composite/
--      partial indexes for primary and active branch invariants.
--   3. Enforces database-level last-active-branch protection for active/verified
--      showrooms and dynamic historical-reference deletion protection.
--   4. Hardens `public.shop_branches` with FORCE ROW LEVEL SECURITY, strict
--      tenant-scoped read policies, REVOKE of direct client mutations, and seeds
--      the `branch.manage` permission code.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SELF-CONTAINED UPDATED_AT TRIGGER HELPER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_shop_branch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 2. ADDITIVELY EXTEND `public.shop_branches`
-- -----------------------------------------------------------------------------
ALTER TABLE public.shop_branches
    ADD COLUMN IF NOT EXISTS city TEXT,
    ADD COLUMN IF NOT EXISTS state TEXT,
    ADD COLUMN IF NOT EXISTS pincode TEXT,
    ADD COLUMN IF NOT EXISTS latitude NUMERIC(9, 6),
    ADD COLUMN IF NOT EXISTS longitude NUMERIC(9, 6),
    ADD COLUMN IF NOT EXISTS collection_instructions TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_sb_name_length'
    ) THEN
        ALTER TABLE public.shop_branches
            ADD CONSTRAINT chk_sb_name_length CHECK (
                char_length(btrim(name)) >= 2 AND char_length(name) <= 160
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_sb_pincode_format'
    ) THEN
        ALTER TABLE public.shop_branches
            ADD CONSTRAINT chk_sb_pincode_format CHECK (
                pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$'
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_sb_latitude_range'
    ) THEN
        ALTER TABLE public.shop_branches
            ADD CONSTRAINT chk_sb_latitude_range CHECK (
                latitude IS NULL OR (latitude >= -90 AND latitude <= 90)
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_sb_longitude_range'
    ) THEN
        ALTER TABLE public.shop_branches
            ADD CONSTRAINT chk_sb_longitude_range CHECK (
                longitude IS NULL OR (longitude >= -180 AND longitude <= 180)
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_sb_lat_lon_pair'
    ) THEN
        ALTER TABLE public.shop_branches
            ADD CONSTRAINT chk_sb_lat_lon_pair CHECK (
                (latitude IS NULL AND longitude IS NULL)
                OR (latitude IS NOT NULL AND longitude IS NOT NULL)
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_sb_collection_instructions_length'
    ) THEN
        ALTER TABLE public.shop_branches
            ADD CONSTRAINT chk_sb_collection_instructions_length CHECK (
                collection_instructions IS NULL OR char_length(collection_instructions) <= 1000
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_sb_primary_must_be_active'
    ) THEN
        ALTER TABLE public.shop_branches
            ADD CONSTRAINT chk_sb_primary_must_be_active CHECK (
                is_primary = false OR status = 'active'
            );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_shop_branches_shop_status_primary
    ON public.shop_branches(shop_id, status, is_primary);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_branches_single_primary
    ON public.shop_branches(shop_id)
    WHERE is_primary = true;

DROP TRIGGER IF EXISTS trg_shop_branches_updated_at ON public.shop_branches;
CREATE TRIGGER trg_shop_branches_updated_at
    BEFORE UPDATE ON public.shop_branches
    FOR EACH ROW EXECUTE FUNCTION public.touch_shop_branch_updated_at();

-- -----------------------------------------------------------------------------
-- 3. BRANCH LIFECYCLE & HISTORICAL INTEGRITY TRIGGER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_shop_branch_invariants()
RETURNS TRIGGER AS $$
DECLARE
    v_shop_is_live BOOLEAN := false;
    v_other_active_exists BOOLEAN := false;
    v_ref_rec RECORD;
    v_has_ref BOOLEAN := false;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.shop_id IS DISTINCT FROM NEW.shop_id THEN
            RAISE EXCEPTION 'Reassigning branch ownership (shop_id) is forbidden.';
        END IF;

        IF OLD.status = 'active' AND NEW.status = 'inactive' THEN
            SELECT EXISTS (
                SELECT 1
                FROM public.shops s
                WHERE s.id = OLD.shop_id
                  AND (s.selling_status = 'active' OR s.verification_status = 'verified')
            ) INTO v_shop_is_live;

            IF v_shop_is_live THEN
                SELECT EXISTS (
                    SELECT 1
                    FROM public.shop_branches b
                    WHERE b.shop_id = OLD.shop_id
                      AND b.id <> OLD.id
                      AND b.status = 'active'
                ) INTO v_other_active_exists;

                IF NOT v_other_active_exists THEN
                    RAISE EXCEPTION 'Cannot deactivate the last active branch of an active or verified showroom.';
                END IF;
            END IF;
        END IF;

        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        -- Preserve historical references from any foreign-key table referencing public.shop_branches
        FOR v_ref_rec IN
            SELECT
                ns.nspname AS schema_name,
                cls.relname AS table_name,
                att.attname AS column_name
            FROM pg_constraint con
            JOIN pg_class cls ON cls.oid = con.conrelid
            JOIN pg_namespace ns ON ns.oid = cls.relnamespace
            JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
            WHERE con.contype = 'f'
              AND con.confrelid = 'public.shop_branches'::regclass
              AND array_length(con.conkey, 1) = 1
        LOOP
            EXECUTE format(
                'SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I = $1)',
                v_ref_rec.schema_name,
                v_ref_rec.table_name,
                v_ref_rec.column_name
            )
            INTO v_has_ref
            USING OLD.id;

            IF v_has_ref THEN
                RAISE EXCEPTION 'Branch cannot be deleted because historical records in %.% reference it. Deactivate the branch instead.',
                    v_ref_rec.schema_name,
                    v_ref_rec.table_name;
            END IF;
        END LOOP;

        RETURN OLD;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_shop_branches_enforce_invariants ON public.shop_branches;
CREATE TRIGGER trg_shop_branches_enforce_invariants
    BEFORE UPDATE OR DELETE ON public.shop_branches
    FOR EACH ROW EXECUTE FUNCTION public.enforce_shop_branch_invariants();

-- -----------------------------------------------------------------------------
-- 4. FORCE ROW LEVEL SECURITY, TENANT ISOLATION & DIRECT WRITE REVOCATION
-- -----------------------------------------------------------------------------
ALTER TABLE public.shop_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_branches FORCE ROW LEVEL SECURITY;

-- All mutations must go through Server Actions enforced by `branch.manage`
-- permission checks, primary/eligibility invariants, and audit logs.
REVOKE INSERT, UPDATE, DELETE ON public.shop_branches FROM authenticated, anon;
REVOKE SELECT ON public.shop_branches FROM anon;
GRANT SELECT ON public.shop_branches TO authenticated;

DROP POLICY IF EXISTS "branches_select_public_or_member" ON public.shop_branches;
DROP POLICY IF EXISTS "branches_all_owner" ON public.shop_branches;
DROP POLICY IF EXISTS "branches_member_or_admin_read" ON public.shop_branches;

CREATE POLICY "branches_member_or_admin_read" ON public.shop_branches
    FOR SELECT TO authenticated
    USING (
        public.is_shop_member(shop_id)
        OR public.has_platform_permission('shops.verify')
        OR public.has_platform_permission('shops.manage')
    );

-- -----------------------------------------------------------------------------
-- 5. SEED GRANULAR `branch.manage` PERMISSION
-- -----------------------------------------------------------------------------
INSERT INTO public.shop_permissions (code, description) VALUES
    (
        'branch.manage',
        'Create, update, activate, deactivate, and configure physical showroom branches and collection counter instructions'
    )
ON CONFLICT (code) DO NOTHING;

