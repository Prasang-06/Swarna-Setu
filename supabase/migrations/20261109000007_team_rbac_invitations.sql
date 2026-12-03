-- =============================================================================
-- Migration: 20261109000007_team_rbac_invitations.sql
-- Module: 04D — Multi-Staff Access Control & Shop RBAC Management
-- Date: 2026-11-09
-- Description:
--   1. Creates `public.shop_invitations` for cryptographic hashed-token staff
--      invitations (OWNER/MANAGER/STAFF standardized role model; invitations
--      strictly limited to 'manager' and 'staff' non-owner roles).
--   2. Enforces single pending invitation per (shop_id, lower(invited_email)).
--   3. Adds DB invariants protecting active showroom ownership and membership
--      integrity (`enforce_shop_membership_invariants`).
--   4. Hardens RLS helper functions with `profiles.account_status = 'active'`
--      and explicit `search_path`, revokes direct authenticated/anon mutations
--      on `shop_memberships`, `shop_membership_permissions`, and
--      `shop_invitations`, and enforces FORCE ROW LEVEL SECURITY.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. HARDEN RLS SECURITY HELPER FUNCTIONS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_platform_permission(perm_code TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.platform_role_assignments ra
        JOIN public.profiles p ON p.id = ra.user_id
        JOIN public.platform_role_permissions rp ON ra.role_code = rp.role_code
        JOIN public.platform_permissions perm ON rp.permission_id = perm.id
        WHERE ra.user_id = auth.uid()
          AND p.account_status = 'active'
          AND ra.revoked_at IS NULL
          AND perm.code = perm_code
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.is_shop_member(target_shop_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.shop_memberships m
        JOIN public.profiles p ON p.id = m.user_id
        WHERE m.shop_id = target_shop_id
          AND m.user_id = auth.uid()
          AND p.account_status = 'active'
          AND m.status = 'active'
          AND m.revoked_at IS NULL
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.is_shop_owner(target_shop_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.shop_memberships m
        JOIN public.profiles p ON p.id = m.user_id
        WHERE m.shop_id = target_shop_id
          AND m.user_id = auth.uid()
          AND p.account_status = 'active'
          AND m.role = 'owner'
          AND m.status = 'active'
          AND m.revoked_at IS NULL
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.has_shop_permission(target_shop_id UUID, perm_code TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    -- Showroom owners implicitly hold shop operational permissions
    IF public.is_shop_owner(target_shop_id) THEN
        RETURN TRUE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.shop_memberships m
        JOIN public.profiles p ON p.id = m.user_id
        JOIN public.shop_membership_permissions mp ON m.id = mp.membership_id
        JOIN public.shop_permissions sp ON mp.permission_id = sp.id
        WHERE m.shop_id = target_shop_id
          AND m.user_id = auth.uid()
          AND p.account_status = 'active'
          AND m.status = 'active'
          AND m.revoked_at IS NULL
          AND sp.code = perm_code
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

-- -----------------------------------------------------------------------------
-- 2. CREATE `public.shop_invitations`
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    invited_email TEXT NOT NULL
        CHECK (
            char_length(btrim(invited_email)) >= 5
            AND char_length(invited_email) <= 320
            AND invited_email = lower(btrim(invited_email))
        ),
    role TEXT NOT NULL
        CHECK (role IN ('manager', 'staff')),
    token_hash TEXT NOT NULL UNIQUE
        CHECK (char_length(token_hash) = 64),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
    delivery_status TEXT NOT NULL DEFAULT 'provider_unavailable'
        CHECK (delivery_status IN ('provider_unavailable', 'sent', 'failed')),
    invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    accepted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    accepted_membership_id UUID REFERENCES public.shop_memberships(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_invitations_active_pending
    ON public.shop_invitations(shop_id, lower(invited_email))
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_shop_invitations_shop_status_created
    ON public.shop_invitations(shop_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shop_invitations_email_status
    ON public.shop_invitations(lower(invited_email), status);

CREATE OR REPLACE FUNCTION public.touch_shop_invitation_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_shop_invitations_updated_at ON public.shop_invitations;
CREATE TRIGGER trg_shop_invitations_updated_at
    BEFORE UPDATE ON public.shop_invitations
    FOR EACH ROW EXECUTE FUNCTION public.touch_shop_invitation_updated_at();

-- -----------------------------------------------------------------------------
-- 3. SHOP MEMBERSHIP LIFECYCLE & LAST-OWNER INVARIANT TRIGGER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_shop_membership_invariants()
RETURNS TRIGGER AS $$
DECLARE
    v_other_active_owner_exists BOOLEAN := false;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.shop_id IS DISTINCT FROM NEW.shop_id OR OLD.user_id IS DISTINCT FROM NEW.user_id THEN
            RAISE EXCEPTION 'Reassigning membership shop_id or user_id is forbidden.';
        END IF;

        IF OLD.role = 'owner' AND OLD.status = 'active' AND OLD.revoked_at IS NULL THEN
            IF NEW.role <> 'owner' OR NEW.status <> 'active' OR NEW.revoked_at IS NOT NULL THEN
                SELECT EXISTS (
                    SELECT 1
                    FROM public.shop_memberships m
                    WHERE m.shop_id = OLD.shop_id
                      AND m.id <> OLD.id
                      AND m.role = 'owner'
                      AND m.status = 'active'
                      AND m.revoked_at IS NULL
                ) INTO v_other_active_owner_exists;

                IF NOT v_other_active_owner_exists THEN
                    RAISE EXCEPTION 'Cannot remove, demote, or revoke the last active owner of a showroom.';
                END IF;
            END IF;
        END IF;

        IF NEW.status = 'revoked' AND NEW.revoked_at IS NULL THEN
            NEW.revoked_at = timezone('utc'::text, now());
        ELSIF NEW.status = 'active' THEN
            NEW.revoked_at = NULL;
        END IF;

        NEW.updated_at = timezone('utc'::text, now());
        RETURN NEW;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_shop_memberships_enforce_invariants ON public.shop_memberships;
CREATE TRIGGER trg_shop_memberships_enforce_invariants
    BEFORE UPDATE ON public.shop_memberships
    FOR EACH ROW EXECUTE FUNCTION public.enforce_shop_membership_invariants();

-- -----------------------------------------------------------------------------
-- 4. FORCE RLS, REVOKE DIRECT WRITES & STRICT TENANT ISOLATION POLICIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.shop_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_memberships FORCE ROW LEVEL SECURITY;

ALTER TABLE public.shop_membership_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_membership_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.shop_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_invitations FORCE ROW LEVEL SECURITY;

-- All writes on memberships, explicit grants, and invitations must flow through
-- audited, transactionally checked Server Actions using service-role database access.
REVOKE INSERT, UPDATE, DELETE ON public.shop_memberships FROM authenticated, anon;
REVOKE SELECT ON public.shop_memberships FROM anon;
GRANT SELECT ON public.shop_memberships TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.shop_membership_permissions FROM authenticated, anon;
REVOKE SELECT ON public.shop_membership_permissions FROM anon;
GRANT SELECT ON public.shop_membership_permissions TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.shop_invitations FROM authenticated, anon;
REVOKE SELECT ON public.shop_invitations FROM anon;
GRANT SELECT ON public.shop_invitations TO authenticated;

-- Drop legacy permissive authenticated write policies on memberships & grants
DROP POLICY IF EXISTS "memberships_select_shop_or_own" ON public.shop_memberships;
DROP POLICY IF EXISTS "memberships_insert_owner" ON public.shop_memberships;
DROP POLICY IF EXISTS "memberships_update_owner" ON public.shop_memberships;
DROP POLICY IF EXISTS "memberships_delete_owner" ON public.shop_memberships;

CREATE POLICY "memberships_select_active_shop_or_own" ON public.shop_memberships
    FOR SELECT TO authenticated
    USING (
        (
            user_id = auth.uid()
            AND status = 'active'
            AND revoked_at IS NULL
        )
        OR public.is_shop_member(shop_id)
        OR public.has_platform_permission('shops.manage')
    );

DROP POLICY IF EXISTS "shop_membership_permissions_owner" ON public.shop_membership_permissions;
DROP POLICY IF EXISTS "shop_membership_permissions_select" ON public.shop_membership_permissions;

CREATE POLICY "shop_membership_permissions_select" ON public.shop_membership_permissions
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.shop_memberships m
            JOIN public.profiles p ON p.id = m.user_id
            WHERE m.id = membership_id
              AND p.account_status = 'active'
              AND m.status = 'active'
              AND m.revoked_at IS NULL
              AND (m.user_id = auth.uid() OR public.is_shop_owner(m.shop_id))
        )
    );

DROP POLICY IF EXISTS "shop_invitations_owner_select" ON public.shop_invitations;
CREATE POLICY "shop_invitations_owner_select" ON public.shop_invitations
    FOR SELECT TO authenticated
    USING (
        public.is_shop_owner(shop_id)
        OR public.has_platform_permission('shops.manage')
    );

