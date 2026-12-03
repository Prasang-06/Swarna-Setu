-- ============================================================================
-- AURIVON — MODULE 08: ADMIN GOVERNANCE, MODERATION & PLATFORM CONTROL
-- Additive, idempotent migration:
--   1. Resolve audit_logs FK cascade (ON DELETE SET NULL -> ON DELETE RESTRICT)
--      while preserving 100% strict append-only trigger immutability.
--   2. Add additive report assignment & onboarding review metadata columns.
--   3. Seed granular least-privilege platform permissions and role mappings.
--   4. Harden PostgreSQL RLS & triggers against:
--      - Customer profile PII enumeration
--      - Suspended user self-reinstatement and stale-session RLS bypass
--      - Fake showroom creation & owner self-verification
-- ============================================================================

--------------------------------------------------------------------------------
-- 1. AUDIT LOGS: RESOLVE FK CASCADE VS APPEND-ONLY TRIGGER CONFLICT SAFELY
--------------------------------------------------------------------------------
-- Previously, actor_id and shop_id referenced profiles(id) and shops(id) with
-- ON DELETE SET NULL, causing PostgreSQL FK cascades to fire an UPDATE on
-- public.audit_logs which collided with trg_audit_logs_no_update (and would
-- otherwise erase historical attribution). Switching to ON DELETE RESTRICT
-- preserves referential integrity and strict append-only immutability.

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_id_fkey;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_actor_id_fkey
  FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_shop_id_fkey;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_shop_id_fkey
  FOREIGN KEY (shop_id) REFERENCES public.shops(id) ON DELETE RESTRICT;

-- Guarantee append-only trigger remains strictly enforced unconditionally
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

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_desc
  ON public.audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_created
  ON public.audit_logs (action, created_at DESC);

--------------------------------------------------------------------------------
-- 2. ADDITIVE GOVERNANCE COLUMNS & INDEXES
--------------------------------------------------------------------------------

ALTER TABLE public.enquiry_reports
  ADD COLUMN IF NOT EXISTS assigned_admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_enquiry_reports_assigned_admin
  ON public.enquiry_reports (assigned_admin_id, status);

CREATE INDEX IF NOT EXISTS idx_enquiry_reports_shop_created
  ON public.enquiry_reports (shop_id, created_at DESC);

ALTER TABLE public.shop_onboarding_applications
  ADD COLUMN IF NOT EXISTS admin_review_notes TEXT,
  ADD COLUMN IF NOT EXISTS last_reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_reviewed_at TIMESTAMPTZ;

--------------------------------------------------------------------------------
-- 3. GRANULAR PLATFORM PERMISSIONS & LEAST-PRIVILEGE ROLE MAPPINGS
--------------------------------------------------------------------------------

INSERT INTO public.platform_permissions (code, description) VALUES
  ('shops.read', 'Read-only inspection of showrooms, onboarding applications, branches and team rosters'),
  ('users.read', 'Read-only inspection of customer and seller account directories'),
  ('users.manage', 'Suspend and reinstate customer and seller accounts with mandatory audit reasons'),
  ('moderation.read', 'Read-only inspection of product moderation queues and history'),
  ('moderation.manage', 'Approve, reject, or request corrections on product catalogue listings'),
  ('reports.read', 'Read-only inspection of engagement reports and immutable quotation histories'),
  ('reports.manage', 'Assign, review, resolve and dismiss engagement and abuse reports'),
  ('content.moderate', 'Controlled administrative moderation of public showroom and product content')
ON CONFLICT (code) DO NOTHING;

-- super_admin: full platform permissions
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'super_admin', id FROM public.platform_permissions
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- platform.admin: full governance permissions except super-admin-only role administration
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'platform.admin', id FROM public.platform_permissions
WHERE code IN (
  'platform.admin',
  'audit.read',
  'shops.read',
  'shops.manage',
  'shops.verify',
  'users.read',
  'users.manage',
  'catalogue.manage',
  'moderation.read',
  'moderation.manage',
  'reports.read',
  'reports.manage',
  'content.moderate',
  'platform.settings.manage'
)
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- verification_admin: showroom onboarding, KYC verification, and audit read only
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'verification_admin', id FROM public.platform_permissions
WHERE code IN ('audit.read', 'shops.read', 'shops.manage', 'shops.verify')
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- moderation_admin: product catalogue, content moderation, and engagement reports only
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'moderation_admin', id FROM public.platform_permissions
WHERE code IN (
  'audit.read',
  'shops.read',
  'catalogue.manage',
  'moderation.read',
  'moderation.manage',
  'reports.read',
  'reports.manage',
  'content.moderate'
)
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- ops_admin: operational governance across shops, catalogue, reports, content, and read-only user inspection
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'ops_admin', id FROM public.platform_permissions
WHERE code IN (
  'audit.read',
  'shops.read',
  'shops.manage',
  'users.read',
  'catalogue.manage',
  'moderation.read',
  'moderation.manage',
  'reports.read',
  'reports.manage',
  'content.moderate'
)
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- support_admin: read-only shops/users inspection + engagement report triage (no suspension, no shop verification, no content edits)
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'support_admin', id FROM public.platform_permissions
WHERE code IN ('audit.read', 'shops.read', 'users.read', 'reports.read', 'reports.manage')
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- finance_admin: strictly read-only audit, shops, and report inspection
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'finance_admin', id FROM public.platform_permissions
WHERE code IN ('audit.read', 'shops.read', 'reports.read')
ON CONFLICT (role_code, permission_id) DO NOTHING;

--------------------------------------------------------------------------------
-- 4. SECURITY HELPER FUNCTIONS FOR ACTIVE-ACCOUNT & TENANT ISOLATION
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_active_profile()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.account_status = 'active'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE
SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.shares_active_shop_with(target_user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    IF NOT public.is_active_profile() THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.shop_memberships m_caller
        JOIN public.shop_memberships m_target ON m_caller.shop_id = m_target.shop_id
        WHERE m_caller.user_id = auth.uid()
          AND m_target.user_id = target_user_id
          AND m_caller.status = 'active'
          AND m_caller.revoked_at IS NULL
          AND m_target.status = 'active'
          AND m_target.revoked_at IS NULL
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE
SET search_path = public, pg_temp;

--------------------------------------------------------------------------------
-- 5. HARDEN PROFILES RLS & ACCOUNT STATUS PROTECTION TRIGGER
--------------------------------------------------------------------------------

-- Prevent cross-user PII enumeration (replaces overly broad profiles_select_own_or_public)
DROP POLICY IF EXISTS "profiles_select_own_or_public" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_strict" ON public.profiles;

CREATE POLICY "profiles_select_strict" ON public.profiles
    FOR SELECT TO authenticated
    USING (
        id = auth.uid()
        OR public.shares_active_shop_with(id)
        OR public.has_platform_permission('users.read')
        OR public.has_platform_permission('users.manage')
        OR public.has_platform_permission('shops.manage')
        OR public.has_platform_permission('audit.read')
        OR public.has_platform_permission('platform.admin')
    );

-- Prevent suspended users from updating their own profile or reinstating themselves
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE TO authenticated
    USING (id = auth.uid() AND account_status = 'active')
    WITH CHECK (id = auth.uid() AND account_status = 'active');

DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update" ON public.profiles
    FOR UPDATE TO authenticated
    USING (
        public.has_platform_permission('users.manage')
        OR public.has_platform_permission('platform.admin')
    )
    WITH CHECK (
        public.has_platform_permission('users.manage')
        OR public.has_platform_permission('platform.admin')
    );

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (id = auth.uid() AND account_status = 'active');

CREATE OR REPLACE FUNCTION public.protect_profile_account_status()
RETURNS TRIGGER AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') OR auth.uid() IS NOT NULL THEN
        IF TG_OP = 'INSERT' AND NEW.account_status IS DISTINCT FROM 'active' THEN
            RAISE EXCEPTION 'Direct creation of non-active profile status is forbidden.';
        END IF;

        IF TG_OP = 'UPDATE' AND OLD.account_status IS DISTINCT FROM NEW.account_status THEN
            IF NOT (
                public.has_platform_permission('users.manage')
                OR public.has_platform_permission('platform.admin')
            ) THEN
                RAISE EXCEPTION 'Direct modification of profile account_status is forbidden.';
            END IF;

            IF NEW.id = auth.uid() AND NEW.account_status <> 'active' THEN
                RAISE EXCEPTION 'Administrators cannot suspend or deactivate their own active account.';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_profiles_protect_account_status ON public.profiles;
CREATE TRIGGER trg_profiles_protect_account_status
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.protect_profile_account_status();

--------------------------------------------------------------------------------
-- 6. HARDEN SHOPS SELF-VERIFICATION BLOCK & SUSPENDED-USER INSERT BLOCK
--------------------------------------------------------------------------------

DROP POLICY IF EXISTS "shops_insert_authenticated" ON public.shops;
CREATE POLICY "shops_insert_authenticated" ON public.shops
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_profile()
        AND verification_status = 'not_submitted'
        AND selling_status = 'pending'
    );

DROP POLICY IF EXISTS "shops_select_public_or_member" ON public.shops;
CREATE POLICY "shops_select_public_or_member" ON public.shops
    FOR SELECT TO authenticated
    USING (
        selling_status = 'active'
        OR public.is_shop_member(id)
        OR public.has_platform_permission('shops.read')
        OR public.has_platform_permission('shops.verify')
        OR public.has_platform_permission('shops.manage')
        OR public.has_platform_permission('platform.admin')
    );

DROP POLICY IF EXISTS "shops_update_authorized" ON public.shops;
CREATE POLICY "shops_update_authorized" ON public.shops
    FOR UPDATE TO authenticated
    USING (
        public.has_shop_permission(id, 'shop.profile.edit')
        OR public.has_platform_permission('shops.verify')
        OR public.has_platform_permission('shops.manage')
        OR public.has_platform_permission('content.moderate')
        OR public.has_platform_permission('platform.admin')
    )
    WITH CHECK (
        public.has_shop_permission(id, 'shop.profile.edit')
        OR public.has_platform_permission('shops.verify')
        OR public.has_platform_permission('shops.manage')
        OR public.has_platform_permission('content.moderate')
        OR public.has_platform_permission('platform.admin')
    );

CREATE OR REPLACE FUNCTION public.prevent_client_shop_status_tampering()
RETURNS TRIGGER AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') OR auth.uid() IS NOT NULL THEN
        IF TG_OP = 'INSERT' THEN
            IF NOT public.is_active_profile() THEN
                RAISE EXCEPTION 'Inactive or suspended accounts cannot create showrooms.';
            END IF;
            IF (
                NEW.verification_status IS DISTINCT FROM 'not_submitted'
                OR NEW.selling_status IS DISTINCT FROM 'pending'
            ) AND NOT (
                public.has_platform_permission('shops.verify')
                OR public.has_platform_permission('platform.admin')
            ) THEN
                RAISE EXCEPTION 'Direct creation of verified or active showroom status is forbidden.';
            END IF;
        ELSIF TG_OP = 'UPDATE' THEN
            IF OLD.verification_status IS DISTINCT FROM NEW.verification_status
               OR OLD.selling_status IS DISTINCT FROM NEW.selling_status THEN
                -- Absolute rule: showroom owners/members may NEVER self-verify or alter own governance status
                IF public.is_shop_member(NEW.id) THEN
                    RAISE EXCEPTION 'Showroom owners and members cannot verify or modify the governance status of their own showroom.';
                END IF;
                IF NOT (
                    public.has_platform_permission('shops.verify')
                    OR public.has_platform_permission('shops.manage')
                    OR public.has_platform_permission('platform.admin')
                ) THEN
                    RAISE EXCEPTION 'Direct modification of showroom verification_status or selling_status is forbidden.';
                END IF;
            END IF;

            IF OLD.slug IS DISTINCT FROM NEW.slug
               AND NOT public.has_platform_permission('platform.admin') THEN
                RAISE EXCEPTION 'Direct modification of showroom slug is forbidden.';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_prevent_client_shop_status_tampering ON public.shops;
CREATE TRIGGER trg_prevent_client_shop_status_tampering
    BEFORE INSERT OR UPDATE ON public.shops
    FOR EACH ROW EXECUTE FUNCTION public.prevent_client_shop_status_tampering();

--------------------------------------------------------------------------------
-- 7. HARDEN SUSPENDED-USER SESSION ENFORCEMENT ACROSS RLS POLICIES
--------------------------------------------------------------------------------

DROP POLICY IF EXISTS "products_admin_read" ON public.products;
CREATE POLICY "products_admin_read" ON public.products
    FOR SELECT TO authenticated
    USING (
        public.has_platform_permission('moderation.read')
        OR public.has_platform_permission('moderation.manage')
        OR public.has_platform_permission('catalogue.manage')
        OR public.has_platform_permission('audit.read')
    );

DROP POLICY IF EXISTS "product_images_shop_read" ON public.product_images;
CREATE POLICY "product_images_shop_read" ON public.product_images
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.products p
            WHERE p.id = product_images.product_id
              AND (
                  public.is_shop_member(p.shop_id)
                  OR public.has_platform_permission('moderation.read')
                  OR public.has_platform_permission('moderation.manage')
                  OR public.has_platform_permission('catalogue.manage')
              )
        )
    );

DROP POLICY IF EXISTS "memberships_select_active_shop_or_own" ON public.shop_memberships;
CREATE POLICY "memberships_select_active_shop_or_own" ON public.shop_memberships
    FOR SELECT TO authenticated
    USING (
        (user_id = auth.uid() AND status = 'active' AND revoked_at IS NULL AND public.is_active_profile())
        OR public.is_shop_member(shop_id)
        OR public.has_platform_permission('shops.read')
        OR public.has_platform_permission('shops.manage')
        OR public.has_platform_permission('users.read')
        OR public.has_platform_permission('users.manage')
    );

DROP POLICY IF EXISTS "enquiries_customer_read" ON public.enquiries;
CREATE POLICY "enquiries_customer_read" ON public.enquiries
    FOR SELECT TO authenticated
    USING (customer_id = auth.uid() AND public.is_active_profile());

DROP POLICY IF EXISTS "cjr_customer_shop_admin_read" ON public.custom_jewellery_requests;
CREATE POLICY "cjr_customer_shop_admin_read" ON public.custom_jewellery_requests
    FOR SELECT TO authenticated
    USING (
        (customer_id = auth.uid() AND public.is_active_profile())
        OR EXISTS (
            SELECT 1 FROM public.enquiries e
            WHERE e.custom_request_id = custom_jewellery_requests.id
              AND (
                  public.has_shop_permission(e.shop_id, 'enquiries.read')
                  OR public.has_shop_permission(e.shop_id, 'quotations.read')
              )
        )
        OR public.has_platform_permission('reports.read')
        OR public.has_platform_permission('audit.read')
    );

DROP POLICY IF EXISTS "cra_customer_shop_admin_read" ON public.custom_request_attachments;
CREATE POLICY "cra_customer_shop_admin_read" ON public.custom_request_attachments
    FOR SELECT TO authenticated
    USING (
        (customer_id = auth.uid() AND public.is_active_profile())
        OR EXISTS (
            SELECT 1 FROM public.enquiries e
            WHERE e.custom_request_id = custom_request_attachments.custom_request_id
              AND (
                  public.has_shop_permission(e.shop_id, 'enquiries.read')
                  OR public.has_shop_permission(e.shop_id, 'quotations.read')
              )
        )
        OR public.has_platform_permission('reports.read')
        OR public.has_platform_permission('audit.read')
    );

DROP POLICY IF EXISTS "er_reporter_or_admin_read" ON public.enquiry_reports;
CREATE POLICY "er_reporter_or_admin_read" ON public.enquiry_reports
    FOR SELECT TO authenticated
    USING (
        (reported_by = auth.uid() AND public.is_active_profile())
        OR public.has_platform_permission('reports.read')
        OR public.has_platform_permission('reports.manage')
        OR public.has_platform_permission('audit.read')
        OR public.has_platform_permission('shops.manage')
    );

DROP POLICY IF EXISTS "quotations_customer_or_shop_read" ON public.quotations;
CREATE POLICY "quotations_customer_or_shop_read" ON public.quotations
    FOR SELECT TO authenticated
    USING (
        public.has_shop_permission(shop_id, 'quotations.read')
        OR (
            status <> 'draft'
            AND public.is_active_profile()
            AND (
                customer_id = auth.uid()
                OR EXISTS (
                    SELECT 1 FROM public.enquiries e
                    WHERE e.id = quotations.enquiry_id
                      AND e.customer_id = auth.uid()
                )
            )
        )
        OR public.has_platform_permission('reports.read')
        OR public.has_platform_permission('audit.read')
    );

DROP POLICY IF EXISTS "customer_wishlist_items_owner_read" ON public.customer_wishlist_items;
CREATE POLICY "customer_wishlist_items_owner_read" ON public.customer_wishlist_items
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id AND public.is_active_profile());

DROP POLICY IF EXISTS "customer_recently_viewed_owner_read" ON public.customer_recently_viewed;
CREATE POLICY "customer_recently_viewed_owner_read" ON public.customer_recently_viewed
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id AND public.is_active_profile());

