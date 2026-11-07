-- SwarnaSetu / Aurivon
-- Module 02: Database Foundation
-- Migration: 20261106000001_foundation_schema.sql
-- Canonical Entities: DOC-01 §3.1, §3.2, §3.3, §3.11

-- Ensure required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

--------------------------------------------------------------------------------
-- 1. IDENTITY AND ACCESS CONTROL FOUNDATIONS
--------------------------------------------------------------------------------

-- 1.1 PROFILES (Auth-linked user profiles)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT,
    phone TEXT,
    email TEXT,
    avatar_path TEXT,
    account_status TEXT NOT NULL DEFAULT 'active'
        CHECK (account_status IN ('active', 'suspended', 'pending', 'deactivated')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 1.2 PLATFORM PERMISSIONS (Platform permission catalogue)
CREATE TABLE IF NOT EXISTS public.platform_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    description TEXT,
    scope TEXT NOT NULL DEFAULT 'platform',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 1.3 PLATFORM ROLE ASSIGNMENTS (Admin role grants per user)
CREATE TABLE IF NOT EXISTS public.platform_role_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role_code TEXT NOT NULL,
    assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    revoked_at TIMESTAMPTZ,
    CONSTRAINT uq_platform_role_user UNIQUE (user_id, role_code)
);

-- 1.4 PLATFORM ROLE PERMISSIONS (Role-to-permission mapping)
CREATE TABLE IF NOT EXISTS public.platform_role_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_code TEXT NOT NULL,
    permission_id UUID NOT NULL REFERENCES public.platform_permissions(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_platform_role_permission UNIQUE (role_code, permission_id)
);

--------------------------------------------------------------------------------
-- 2. SHOP AND MEMBERSHIP FOUNDATIONS
--------------------------------------------------------------------------------

-- 2.1 SHOPS (Business profile and verification baseline)
CREATE TABLE IF NOT EXISTS public.shops (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE,
    legal_name TEXT,
    display_name TEXT NOT NULL,
    description TEXT,
    contact_email TEXT,
    contact_phone TEXT,
    address TEXT,
    locality TEXT DEFAULT 'Nagpur',
    website TEXT,
    verification_status TEXT NOT NULL DEFAULT 'not_submitted'
        CHECK (verification_status IN ('not_submitted', 'submitted', 'under_review', 'verified', 'rejected', 'suspended')),
    selling_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (selling_status IN ('active', 'pending', 'suspended', 'restricted')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 2.2 SHOP MEMBERSHIPS (User-to-shop relationship)
CREATE TABLE IF NOT EXISTS public.shop_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'staff'
        CHECK (role IN ('owner', 'manager', 'catalogue_staff', 'order_staff', 'finance_staff', 'staff')),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'invited', 'suspended', 'revoked')),
    invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_shop_user_membership UNIQUE (shop_id, user_id)
);

-- 2.3 SHOP BRANCHES (Future-ready branch infrastructure)
CREATE TABLE IF NOT EXISTS public.shop_branches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT,
    address TEXT,
    locality TEXT,
    contact_phone TEXT,
    is_primary BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 2.4 SHOP STATUS HISTORY (Audit trail for shop status transitions)
CREATE TABLE IF NOT EXISTS public.shop_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    old_status TEXT,
    new_status TEXT NOT NULL,
    reason TEXT,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 2.5 SHOP PERMISSIONS (Shop-level permission catalogue)
CREATE TABLE IF NOT EXISTS public.shop_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 2.6 SHOP MEMBERSHIP PERMISSIONS (Granular staff permission grants)
CREATE TABLE IF NOT EXISTS public.shop_membership_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    membership_id UUID NOT NULL REFERENCES public.shop_memberships(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES public.shop_permissions(id) ON DELETE CASCADE,
    granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_membership_permission UNIQUE (membership_id, permission_id)
);

--------------------------------------------------------------------------------
-- 3. DRAFT CATEGORY INFRASTRUCTURE
--------------------------------------------------------------------------------

-- 3.1 CATEGORIES (Hierarchical category tree)
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

--------------------------------------------------------------------------------
-- 4. AUDIT EVENT INFRASTRUCTURE
--------------------------------------------------------------------------------

-- 4.1 AUDIT LOGS (Append-only governance trail)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_role TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL,
    reason TEXT,
    before_state JSONB,
    after_state JSONB,
    request_id TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

--------------------------------------------------------------------------------
-- 5. PLATFORM SETTINGS INFRASTRUCTURE
--------------------------------------------------------------------------------

-- 5.1 PLATFORM SETTINGS (Controlled platform key-value settings)
CREATE TABLE IF NOT EXISTS public.platform_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    is_secret BOOLEAN NOT NULL DEFAULT false,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 5.2 PORTAL MAINTENANCE STATES (Per-portal emergency/maintenance controls)
CREATE TABLE IF NOT EXISTS public.portal_maintenance_states (
    portal_code TEXT PRIMARY KEY
        CHECK (portal_code IN ('customer', 'jeweller', 'admin')),
    is_maintenance BOOLEAN NOT NULL DEFAULT false,
    message TEXT,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

--------------------------------------------------------------------------------
-- 6. INDEXES FOR ACTUAL ACCESS PATTERNS
--------------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_profiles_account_status ON public.profiles(account_status);
CREATE INDEX IF NOT EXISTS idx_platform_role_assignments_user ON public.platform_role_assignments(user_id, role_code);
CREATE INDEX IF NOT EXISTS idx_shops_status ON public.shops(verification_status, selling_status);
CREATE INDEX IF NOT EXISTS idx_shop_memberships_user ON public.shop_memberships(user_id, status);
CREATE INDEX IF NOT EXISTS idx_shop_memberships_shop ON public.shop_memberships(shop_id, status);
CREATE INDEX IF NOT EXISTS idx_shop_branches_shop ON public.shop_branches(shop_id, is_primary);
CREATE INDEX IF NOT EXISTS idx_shop_status_history_shop ON public.shop_status_history(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_categories_parent ON public.categories(parent_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_active ON public.categories(is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_shop ON public.audit_logs(shop_id, created_at DESC);

--------------------------------------------------------------------------------
-- 7. SECURITY HELPER FUNCTIONS (FOR RLS)
--------------------------------------------------------------------------------

-- Check if current authenticated user has a specific platform permission
CREATE OR REPLACE FUNCTION public.has_platform_permission(perm_code TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.platform_role_assignments ra
        JOIN public.platform_role_permissions rp ON ra.role_code = rp.role_code
        JOIN public.platform_permissions p ON rp.permission_id = p.id
        WHERE ra.user_id = auth.uid()
          AND ra.revoked_at IS NULL
          AND p.code = perm_code
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Check if current authenticated user is an active member of the given shop
CREATE OR REPLACE FUNCTION public.is_shop_member(target_shop_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.shop_memberships m
        WHERE m.shop_id = target_shop_id
          AND m.user_id = auth.uid()
          AND m.status = 'active'
          AND m.revoked_at IS NULL
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Check if current authenticated user is an active owner of the given shop
CREATE OR REPLACE FUNCTION public.is_shop_owner(target_shop_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.shop_memberships m
        WHERE m.shop_id = target_shop_id
          AND m.user_id = auth.uid()
          AND m.role = 'owner'
          AND m.status = 'active'
          AND m.revoked_at IS NULL
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Check if current authenticated user has a specific shop permission
CREATE OR REPLACE FUNCTION public.has_shop_permission(target_shop_id UUID, perm_code TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    -- Shop owners implicitly hold all shop permissions
    IF public.is_shop_owner(target_shop_id) THEN
        RETURN TRUE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.shop_memberships m
        JOIN public.shop_membership_permissions mp ON m.id = mp.membership_id
        JOIN public.shop_permissions sp ON mp.permission_id = sp.id
        WHERE m.shop_id = target_shop_id
          AND m.user_id = auth.uid()
          AND m.status = 'active'
          AND m.revoked_at IS NULL
          AND sp.code = perm_code
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

--------------------------------------------------------------------------------
-- 8. AUTH TRIGGER: AUTO-CREATE PROFILE ON USER REGISTRATION
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, email, display_name, account_status)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(
            NEW.raw_user_meta_data->>'display_name',
            NEW.raw_user_meta_data->>'full_name',
            split_part(NEW.email, '@', 1)
        ),
        'active'
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Bind trigger to auth.users if auth schema is present
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
        DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
        CREATE TRIGGER on_auth_user_created
            AFTER INSERT ON auth.users
            FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
    END IF;
END $$;

--------------------------------------------------------------------------------
-- 9. ROW-LEVEL SECURITY (RLS) POLICIES
--------------------------------------------------------------------------------

-- Enable RLS on all foundation tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_membership_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_maintenance_states ENABLE ROW LEVEL SECURITY;

-- 9.1 PROFILES POLICIES
CREATE POLICY "profiles_select_own_or_public" ON public.profiles
    FOR SELECT TO authenticated
    USING (id = auth.uid() OR account_status = 'active');

CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE TO authenticated
    USING (id = auth.uid())
    WITH CHECK (id = auth.uid());

CREATE POLICY "profiles_insert_own" ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (id = auth.uid());

-- 9.2 SHOPS POLICIES
CREATE POLICY "shops_select_public_or_member" ON public.shops
    FOR SELECT TO authenticated
    USING (selling_status = 'active' OR public.is_shop_member(id) OR public.has_platform_permission('shops.manage'));

CREATE POLICY "shops_insert_authenticated" ON public.shops
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "shops_update_owner" ON public.shops
    FOR UPDATE TO authenticated
    USING (public.is_shop_owner(id) OR public.has_platform_permission('shops.manage'))
    WITH CHECK (public.is_shop_owner(id) OR public.has_platform_permission('shops.manage'));

-- 9.3 SHOP MEMBERSHIPS POLICIES
CREATE POLICY "memberships_select_shop_or_own" ON public.shop_memberships
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.is_shop_member(shop_id) OR public.has_platform_permission('shops.manage'));

CREATE POLICY "memberships_insert_owner" ON public.shop_memberships
    FOR INSERT TO authenticated
    WITH CHECK (public.is_shop_owner(shop_id) OR public.has_platform_permission('shops.manage'));

CREATE POLICY "memberships_update_owner" ON public.shop_memberships
    FOR UPDATE TO authenticated
    USING (public.is_shop_owner(shop_id) OR public.has_platform_permission('shops.manage'))
    WITH CHECK (public.is_shop_owner(shop_id) OR public.has_platform_permission('shops.manage'));

CREATE POLICY "memberships_delete_owner" ON public.shop_memberships
    FOR DELETE TO authenticated
    USING (public.is_shop_owner(shop_id) OR public.has_platform_permission('shops.manage'));

-- 9.4 SHOP BRANCHES POLICIES
CREATE POLICY "branches_select_public_or_member" ON public.shop_branches
    FOR SELECT TO authenticated
    USING (status = 'active' OR public.is_shop_member(shop_id));

CREATE POLICY "branches_all_owner" ON public.shop_branches
    FOR ALL TO authenticated
    USING (public.is_shop_owner(shop_id) OR public.has_shop_permission(shop_id, 'branches.manage'))
    WITH CHECK (public.is_shop_owner(shop_id) OR public.has_shop_permission(shop_id, 'branches.manage'));

-- 9.5 SHOP STATUS HISTORY POLICIES
CREATE POLICY "status_history_select_member" ON public.shop_status_history
    FOR SELECT TO authenticated
    USING (public.is_shop_member(shop_id) OR public.has_platform_permission('shops.manage'));

-- 9.6 PERMISSIONS & ROLE POLICIES (Read for authenticated, write for super admin)
CREATE POLICY "platform_permissions_select" ON public.platform_permissions
    FOR SELECT TO authenticated USING (true);

CREATE POLICY "platform_role_assignments_select" ON public.platform_role_assignments
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.has_platform_permission('admin.users.manage'));

CREATE POLICY "platform_role_permissions_select" ON public.platform_role_permissions
    FOR SELECT TO authenticated USING (true);

CREATE POLICY "shop_permissions_select" ON public.shop_permissions
    FOR SELECT TO authenticated USING (true);

CREATE POLICY "shop_membership_permissions_select" ON public.shop_membership_permissions
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.shop_memberships m
        WHERE m.id = membership_id AND (m.user_id = auth.uid() OR public.is_shop_owner(m.shop_id))
    ));

CREATE POLICY "shop_membership_permissions_owner" ON public.shop_membership_permissions
    FOR ALL TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.shop_memberships m
        WHERE m.id = membership_id AND public.is_shop_owner(m.shop_id)
    ))
    WITH CHECK (EXISTS (
        SELECT 1 FROM public.shop_memberships m
        WHERE m.id = membership_id AND public.is_shop_owner(m.shop_id)
    ));

-- 9.7 CATEGORIES POLICIES (Public read for active; admin manage)
CREATE POLICY "categories_select_active" ON public.categories
    FOR SELECT TO authenticated, anon
    USING (is_active = true OR public.has_platform_permission('catalogue.manage'));

CREATE POLICY "categories_admin_manage" ON public.categories
    FOR ALL TO authenticated
    USING (public.has_platform_permission('catalogue.manage'))
    WITH CHECK (public.has_platform_permission('catalogue.manage'));

-- 9.8 AUDIT LOGS POLICIES (Append-only; read restricted to admin / shop owner for own shop)
CREATE POLICY "audit_logs_select_admin_or_shop" ON public.audit_logs
    FOR SELECT TO authenticated
    USING (
        public.has_platform_permission('audit.read')
        OR (shop_id IS NOT NULL AND public.is_shop_owner(shop_id))
    );

-- Prevent any UPDATE or DELETE on audit logs (Append-Only Invariant)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_modification()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are strictly append-only and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_no_update ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_no_update
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_modification();

-- 9.9 PLATFORM SETTINGS POLICIES
CREATE POLICY "platform_settings_select_non_secret" ON public.platform_settings
    FOR SELECT TO authenticated
    USING (is_secret = false OR public.has_platform_permission('platform.settings.manage'));

CREATE POLICY "platform_settings_admin_manage" ON public.platform_settings
    FOR ALL TO authenticated
    USING (public.has_platform_permission('platform.settings.manage'))
    WITH CHECK (public.has_platform_permission('platform.settings.manage'));

-- 9.10 PORTAL MAINTENANCE POLICIES (Public read, admin write)
CREATE POLICY "portal_maintenance_select" ON public.portal_maintenance_states
    FOR SELECT TO authenticated, anon USING (true);

CREATE POLICY "portal_maintenance_admin" ON public.portal_maintenance_states
    FOR ALL TO authenticated
    USING (public.has_platform_permission('platform.settings.manage'))
    WITH CHECK (public.has_platform_permission('platform.settings.manage'));

--------------------------------------------------------------------------------
-- 10. FOUNDATION SEED DATA
--------------------------------------------------------------------------------

-- Standard Platform Permissions
INSERT INTO public.platform_permissions (code, description) VALUES
    ('platform.admin', 'Full platform administrator access'),
    ('platform.settings.manage', 'Manage platform settings and maintenance states'),
    ('shops.manage', 'Review and manage shops platform-wide'),
    ('shops.verify', 'Perform verification checks on shops'),
    ('catalogue.manage', 'Moderate and manage category and catalogue listings'),
    ('audit.read', 'Read platform-wide audit logs'),
    ('admin.users.manage', 'Assign and manage platform administrative roles')
ON CONFLICT (code) DO NOTHING;

-- Standard Shop Permissions
INSERT INTO public.shop_permissions (code, description) VALUES
    ('shop.profile.update', 'Update shop profile and public information'),
    ('catalogue.read', 'Read shop catalogue drafts and listings'),
    ('catalogue.create', 'Create new draft products in shop catalogue'),
    ('catalogue.update', 'Update existing shop catalogue items'),
    ('catalogue.archive', 'Archive shop catalogue items'),
    ('inventory.read', 'Read shop inventory levels and availability'),
    ('inventory.update', 'Update shop inventory levels and availability'),
    ('orders.read', 'Read shop customer orders'),
    ('orders.update_status', 'Update order workflow and fulfilment status'),
    ('orders.record_collection', 'Confirm and record in-store collection'),
    ('quotations.read', 'Read custom design enquiries and quotations'),
    ('quotations.manage', 'Create and send quotations to customers'),
    ('staff.read', 'View shop staff memberships'),
    ('staff.manage', 'Invite, update, and revoke staff memberships'),
    ('branches.manage', 'Manage shop branch locations'),
    ('reports.read', 'View shop-scoped operational reports'),
    ('subscription.read', 'View shop subscription and settlement status')
ON CONFLICT (code) DO NOTHING;

-- Standard Maintenance States for Portals
INSERT INTO public.portal_maintenance_states (portal_code, is_maintenance, message) VALUES
    ('customer', false, 'The marketplace is operational.'),
    ('jeweller', false, 'The jeweller portal is operational.'),
    ('admin', false, 'The admin console is operational.')
ON CONFLICT (portal_code) DO NOTHING;

-- Draft Initial Top-Level Categories (Marked DRAFT / subject to Product Owner review)
INSERT INTO public.categories (name, slug, sort_order) VALUES
    ('Necklaces', 'necklaces', 10),
    ('Earrings', 'earrings', 20),
    ('Rings', 'rings', 30),
    ('Bangles', 'bangles', 40),
    ('Bracelets', 'bracelets', 50),
    ('Chains', 'chains', 60),
    ('Pendants', 'pendants', 70),
    ('Mangalsutras', 'mangalsutras', 80),
    ('Anklets', 'anklets', 90),
    ('Nose Jewellery', 'nose-jewellery', 100),
    ('Bridal Sets', 'bridal-sets', 110),
    ('Jewellery Sets', 'jewellery-sets', 120),
    ('Men''s Jewellery', 'mens-jewellery', 130)
ON CONFLICT (slug) DO NOTHING;

