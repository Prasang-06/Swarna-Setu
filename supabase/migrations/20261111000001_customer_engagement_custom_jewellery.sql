-- =============================================================================
-- Migration: 20261111000001_customer_engagement_custom_jewellery.sql
-- Module: 07 — Customer Engagement & Custom Jewellery Architecture
-- Date: 2026-11-11
-- Description:
--   1. Seeds granular fail-closed shop permissions for enquiries without
--      elevating baseline MANAGER or STAFF roles.
--   2. Creates dedicated private Supabase Storage bucket
--      `private-custom-references` (`public = false`) for customer design refs.
--   3. Creates `custom_jewellery_requests` integrated with Module 05A taxonomy.
--   4. Extends `enquiries` additively (preserving all existing records) with
--      `reference_number`, `subject`, `custom_request_id`,
--      `assigned_membership_id`, `assigned_by`, `assigned_at`,
--      `last_responded_at`, `closed_at`, `submission_hash`, and `version`.
--   5. Creates `custom_request_attachments`, `enquiry_internal_notes`,
--      `enquiry_status_history`, `enquiry_reports`, `quotation_status_history`,
--      `notifications`, and `notification_preferences`.
--   6. Extends `quotations` for draft/decline/withdraw/revision_requested states,
--      optimistic concurrency `version`, and custom_request links while keeping
--      issued/non-draft monetary & design snapshots strictly immutable.
--   7. Enforces ENABLE + FORCE ROW LEVEL SECURITY and revokes client write
--      privileges across all engagement & notification tables.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. GRANULAR SHOP PERMISSIONS FOR ENQUIRIES (FAIL-CLOSED DEFAULT FOR NON-OWNERS)
-- -----------------------------------------------------------------------------
INSERT INTO public.shop_permissions (code, description) VALUES
    ('enquiries.read', 'View showroom customer enquiries, custom requests, and permitted attachments'),
    ('enquiries.manage', 'Update enquiry status, send customer responses, and add internal notes'),
    ('enquiries.assign', 'Assign showroom enquiries to authorised team members')
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. DEDICATED PRIVATE STORAGE BUCKET FOR CUSTOMER DESIGN REFERENCES
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'private-custom-references',
    'private-custom-references',
    false,
    5242880, -- 5 MiB max per image
    ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- 3. CUSTOM JEWELLERY REQUESTS (INTEGRATED WITH MODULE 05A TAXONOMY)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.custom_jewellery_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_number TEXT NOT NULL UNIQUE,
    customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    subcategory_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    product_type_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    jewellery_type TEXT,
    metal_preference TEXT,
    purity_preference TEXT,
    stone_preference TEXT,
    design_description TEXT NOT NULL,
    occasion TEXT,
    approx_weight_grams NUMERIC(10, 3),
    weight_notes TEXT,
    budget_min NUMERIC(14, 2),
    budget_max NUMERIC(14, 2),
    budget_label TEXT,
    currency TEXT NOT NULL DEFAULT 'INR',
    preferred_contact TEXT,
    additional_requirements TEXT,
    is_partial BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'submitted',
    version INT NOT NULL DEFAULT 1,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_cjr_status CHECK (
        status IN (
            'submitted',
            'under_review',
            'quotation_sent',
            'revision_requested',
            'accepted',
            'declined',
            'completed',
            'cancelled'
        )
    ),
    CONSTRAINT chk_cjr_weight_pos CHECK (approx_weight_grams IS NULL OR approx_weight_grams > 0),
    CONSTRAINT chk_cjr_budget_bounds CHECK (
        (budget_min IS NULL OR budget_min >= 0)
        AND (budget_max IS NULL OR budget_max >= 0)
        AND (budget_min IS NULL OR budget_max IS NULL OR budget_max >= budget_min)
    ),
    CONSTRAINT chk_cjr_version_pos CHECK (version >= 1)
);

CREATE INDEX IF NOT EXISTS idx_custom_requests_customer_created
    ON public.custom_jewellery_requests(customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_custom_requests_status_created
    ON public.custom_jewellery_requests(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_custom_requests_category
    ON public.custom_jewellery_requests(category_id);

-- -----------------------------------------------------------------------------
-- 4. EXTEND ENQUIRIES ADDITIVELY (PRESERVING EXISTING ROWS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.enquiries
    ADD COLUMN IF NOT EXISTS reference_number TEXT,
    ADD COLUMN IF NOT EXISTS subject TEXT,
    ADD COLUMN IF NOT EXISTS custom_request_id UUID REFERENCES public.custom_jewellery_requests(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS assigned_membership_id UUID REFERENCES public.shop_memberships(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_responded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS submission_hash TEXT,
    ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

-- Backfill reference_number cleanly for any existing enquiry rows
UPDATE public.enquiries
SET reference_number = 'ENQ-' || to_char(created_at AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || upper(substr(replace(id::text, '-', ''), 1, 6))
WHERE reference_number IS NULL;

ALTER TABLE public.enquiries
    ALTER COLUMN reference_number SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_enquiries_reference_number'
    ) THEN
        ALTER TABLE public.enquiries
            ADD CONSTRAINT uq_enquiries_reference_number UNIQUE (reference_number);
    END IF;
END $$;

ALTER TABLE public.enquiries DROP CONSTRAINT IF EXISTS chk_enquiry_status;
ALTER TABLE public.enquiries
    ADD CONSTRAINT chk_enquiry_status CHECK (
        status IN ('pending', 'in_review', 'responded', 'quoted', 'closed')
    );

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_enquiry_version_pos'
    ) THEN
        ALTER TABLE public.enquiries
            ADD CONSTRAINT chk_enquiry_version_pos CHECK (version >= 1);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_enquiries_customer_created
    ON public.enquiries(customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_enquiries_shop_status_created
    ON public.enquiries(shop_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_enquiries_custom_request
    ON public.enquiries(custom_request_id)
    WHERE custom_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_enquiries_assigned_member
    ON public.enquiries(assigned_membership_id)
    WHERE assigned_membership_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_enquiries_dedupe_lookup
    ON public.enquiries(customer_id, shop_id, submission_hash, created_at DESC)
    WHERE submission_hash IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 5. PRIVATE DESIGN REFERENCE ATTACHMENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.custom_request_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    custom_request_id UUID NOT NULL REFERENCES public.custom_jewellery_requests(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    storage_bucket TEXT NOT NULL DEFAULT 'private-custom-references',
    storage_object_path TEXT NOT NULL UNIQUE,
    retrieval_path TEXT NOT NULL UNIQUE,
    original_file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes INT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
    sha256_checksum TEXT NOT NULL,
    caption TEXT,
    status TEXT NOT NULL DEFAULT 'uploaded',
    removed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_cra_bucket CHECK (storage_bucket = 'private-custom-references'),
    CONSTRAINT chk_cra_mime CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    CONSTRAINT chk_cra_status CHECK (status IN ('uploaded', 'removed'))
);

CREATE INDEX IF NOT EXISTS idx_custom_attachments_request_status
    ON public.custom_request_attachments(custom_request_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_custom_attachments_customer
    ON public.custom_request_attachments(customer_id);

-- -----------------------------------------------------------------------------
-- 6. SELLER INTERNAL NOTES (STRICTLY HIDDEN FROM CUSTOMERS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.enquiry_internal_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enquiry_id UUID NOT NULL REFERENCES public.enquiries(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    note_body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_ein_note_nonempty CHECK (char_length(trim(note_body)) >= 1)
);

CREATE INDEX IF NOT EXISTS idx_enquiry_internal_notes_enquiry
    ON public.enquiry_internal_notes(enquiry_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_enquiry_internal_notes_shop
    ON public.enquiry_internal_notes(shop_id);

-- -----------------------------------------------------------------------------
-- 7. ENQUIRY & CUSTOM REQUEST STATUS HISTORY
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.enquiry_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type TEXT NOT NULL,
    enquiry_id UUID REFERENCES public.enquiries(id) ON DELETE CASCADE,
    custom_request_id UUID REFERENCES public.custom_jewellery_requests(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT NOT NULL,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_role TEXT NOT NULL,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_esh_entity_type CHECK (entity_type IN ('enquiry', 'custom_request')),
    CONSTRAINT chk_esh_target_link CHECK (
        (entity_type = 'enquiry' AND enquiry_id IS NOT NULL)
        OR (entity_type = 'custom_request' AND custom_request_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_enquiry_status_history_enquiry
    ON public.enquiry_status_history(enquiry_id, created_at ASC)
    WHERE enquiry_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_enquiry_status_history_custom_req
    ON public.enquiry_status_history(custom_request_id, created_at ASC)
    WHERE custom_request_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 8. ENQUIRY / ENGAGEMENT REPORTS FOR ADMIN GOVERNANCE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.enquiry_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    enquiry_id UUID REFERENCES public.enquiries(id) ON DELETE CASCADE,
    custom_request_id UUID REFERENCES public.custom_jewellery_requests(id) ON DELETE CASCADE,
    shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL,
    reported_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    reporter_role TEXT NOT NULL,
    reason_category TEXT NOT NULL,
    details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    admin_notes TEXT,
    resolution_action TEXT,
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_er_reporter_role CHECK (reporter_role IN ('customer', 'seller')),
    CONSTRAINT chk_er_status CHECK (status IN ('open', 'under_review', 'resolved', 'dismissed')),
    CONSTRAINT chk_er_target CHECK (enquiry_id IS NOT NULL OR custom_request_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_enquiry_reports_status_created
    ON public.enquiry_reports(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_enquiry_reports_reporter
    ON public.enquiry_reports(reported_by);

-- -----------------------------------------------------------------------------
-- 9. EXTEND QUOTATIONS FOR FULL LIFECYCLE, DRAFT/DECLINE/WITHDRAW/REVISION & OCC
-- -----------------------------------------------------------------------------
ALTER TABLE public.quotations
    ADD COLUMN IF NOT EXISTS custom_request_id UUID REFERENCES public.custom_jewellery_requests(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS proposed_design_details TEXT,
    ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS declined_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS revision_requested_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS customer_response_message TEXT,
    ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

ALTER TABLE public.quotations DROP CONSTRAINT IF EXISTS chk_quotation_status;
ALTER TABLE public.quotations
    ADD CONSTRAINT chk_quotation_status CHECK (
        status IN (
            'draft',
            'issued',
            'revised',
            'superseded',
            'accepted',
            'declined',
            'expired',
            'withdrawn',
            'cancelled',
            'revision_requested'
        )
    );

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_quotation_occ_version_pos'
    ) THEN
        ALTER TABLE public.quotations
            ADD CONSTRAINT chk_quotation_occ_version_pos CHECK (version >= 1);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_quotations_custom_request
    ON public.quotations(custom_request_id)
    WHERE custom_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_quotations_status_valid_until
    ON public.quotations(status, valid_until);

-- Upgrade quotation immutability trigger:
--   - Draft quotations (`OLD.status = 'draft'`) may be edited prior to issuance.
--   - Non-draft quotations (`OLD.status <> 'draft'`) NEVER allow reverting to 'draft'
--     or modifying any monetary, rate, snapshot, validity, design, or identity column.
--     Only controlled status workflow transitions, supersession pointer, response
--     timestamps/message, `updated_by`, and OCC `version` may change.
CREATE OR REPLACE FUNCTION public.enforce_quotation_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status <> 'draft' THEN
        IF NEW.status = 'draft' THEN
            RAISE EXCEPTION 'Issued quotations are immutable; cannot revert to draft.';
        END IF;

        IF OLD.rate_record_id IS DISTINCT FROM NEW.rate_record_id
           OR OLD.price_snapshot_id IS DISTINCT FROM NEW.price_snapshot_id
           OR OLD.pricing_mode IS DISTINCT FROM NEW.pricing_mode
           OR OLD.is_manual_adjustment IS DISTINCT FROM NEW.is_manual_adjustment
           OR OLD.currency IS DISTINCT FROM NEW.currency
           OR OLD.rate_snapshot_json IS DISTINCT FROM NEW.rate_snapshot_json
           OR OLD.inputs_snapshot_json IS DISTINCT FROM NEW.inputs_snapshot_json
           OR OLD.breakdown_snapshot_json IS DISTINCT FROM NEW.breakdown_snapshot_json
           OR OLD.calculated_pre_tax IS DISTINCT FROM NEW.calculated_pre_tax
           OR OLD.calculated_tax IS DISTINCT FROM NEW.calculated_tax
           OR OLD.calculated_total IS DISTINCT FROM NEW.calculated_total
           OR OLD.adjusted_pre_tax IS DISTINCT FROM NEW.adjusted_pre_tax
           OR OLD.adjusted_tax IS DISTINCT FROM NEW.adjusted_tax
           OR OLD.adjusted_total IS DISTINCT FROM NEW.adjusted_total
           OR OLD.adjustment_delta IS DISTINCT FROM NEW.adjustment_delta
           OR OLD.adjustment_reason IS DISTINCT FROM NEW.adjustment_reason
           OR OLD.validity_hours IS DISTINCT FROM NEW.validity_hours
           OR OLD.issued_at IS DISTINCT FROM NEW.issued_at
           OR OLD.valid_until IS DISTINCT FROM NEW.valid_until
           OR OLD.quotation_group_id IS DISTINCT FROM NEW.quotation_group_id
           OR OLD.quotation_number IS DISTINCT FROM NEW.quotation_number
           OR OLD.version_number IS DISTINCT FROM NEW.version_number
           OR OLD.enquiry_id IS DISTINCT FROM NEW.enquiry_id
           OR OLD.shop_id IS DISTINCT FROM NEW.shop_id
           OR OLD.product_id IS DISTINCT FROM NEW.product_id
           OR OLD.customer_id IS DISTINCT FROM NEW.customer_id
           OR OLD.custom_request_id IS DISTINCT FROM NEW.custom_request_id
           OR OLD.seller_notes IS DISTINCT FROM NEW.seller_notes
           OR OLD.proposed_design_details IS DISTINCT FROM NEW.proposed_design_details
           OR OLD.created_by IS DISTINCT FROM NEW.created_by THEN
            RAISE EXCEPTION 'Issued quotations are immutable; create a revised quotation version instead.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 10. QUOTATION STATUS HISTORY
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quotation_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quotation_id UUID NOT NULL REFERENCES public.quotations(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT NOT NULL,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_role TEXT NOT NULL,
    message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quotation_status_history_qid
    ON public.quotation_status_history(quotation_id, created_at ASC);

-- -----------------------------------------------------------------------------
-- 11. PERSISTENT NOTIFICATIONS & USER PREFERENCES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    recipient_shop_id UUID REFERENCES public.shops(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID NOT NULL,
    title TEXT NOT NULL,
    safe_preview TEXT NOT NULL,
    target_path TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    delivery_channel TEXT NOT NULL DEFAULT 'in_app',
    delivery_status TEXT NOT NULL DEFAULT 'stored',
    provider_name TEXT,
    provider_error TEXT,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_notif_channel CHECK (delivery_channel IN ('in_app', 'email')),
    CONSTRAINT chk_notif_delivery_status CHECK (
        delivery_status IN ('stored', 'sent', 'failed', 'provider_unavailable', 'skipped_preference')
    )
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
    ON public.notifications(recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_unread
    ON public.notifications(recipient_user_id, created_at DESC)
    WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS public.notification_preferences (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    in_app_enabled BOOLEAN NOT NULL DEFAULT true,
    email_enabled BOOLEAN NOT NULL DEFAULT true,
    enquiry_updates BOOLEAN NOT NULL DEFAULT true,
    custom_request_updates BOOLEAN NOT NULL DEFAULT true,
    quotation_updates BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 12. STRICT RLS, FORCE RLS & PRIVILEGE REVOKE BOUNDARIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.custom_jewellery_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_jewellery_requests FORCE ROW LEVEL SECURITY;

ALTER TABLE public.custom_request_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_request_attachments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.enquiry_internal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enquiry_internal_notes FORCE ROW LEVEL SECURITY;

ALTER TABLE public.enquiry_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enquiry_status_history FORCE ROW LEVEL SECURITY;

ALTER TABLE public.enquiry_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enquiry_reports FORCE ROW LEVEL SECURITY;

ALTER TABLE public.quotation_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotation_status_history FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences FORCE ROW LEVEL SECURITY;

-- Block anonymous access & direct writes on all engagement & notification tables
REVOKE ALL ON public.custom_jewellery_requests FROM anon, public;
REVOKE ALL ON public.custom_request_attachments FROM anon, public;
REVOKE ALL ON public.enquiry_internal_notes FROM anon, public;
REVOKE ALL ON public.enquiry_status_history FROM anon, public;
REVOKE ALL ON public.enquiry_reports FROM anon, public;
REVOKE ALL ON public.quotation_status_history FROM anon, public;
REVOKE ALL ON public.notifications FROM anon, public;
REVOKE ALL ON public.notification_preferences FROM anon, public;

REVOKE INSERT, UPDATE, DELETE ON public.custom_jewellery_requests FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.custom_request_attachments FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.enquiry_internal_notes FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.enquiry_status_history FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.enquiry_reports FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.quotation_status_history FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.notification_preferences FROM authenticated, anon;

REVOKE SELECT ON public.enquiries FROM anon;
REVOKE SELECT ON public.custom_jewellery_requests FROM anon;
REVOKE SELECT ON public.custom_request_attachments FROM anon;
REVOKE SELECT ON public.enquiry_internal_notes FROM anon;
REVOKE SELECT ON public.enquiry_status_history FROM anon;
REVOKE SELECT ON public.enquiry_reports FROM anon;
REVOKE SELECT ON public.quotation_status_history FROM anon;
REVOKE SELECT ON public.notifications FROM anon;
REVOKE SELECT ON public.notification_preferences FROM anon;

GRANT SELECT ON public.custom_jewellery_requests TO authenticated;
GRANT SELECT ON public.custom_request_attachments TO authenticated;
GRANT SELECT ON public.enquiry_internal_notes TO authenticated;
GRANT SELECT ON public.enquiry_status_history TO authenticated;
GRANT SELECT ON public.enquiry_reports TO authenticated;
GRANT SELECT ON public.quotation_status_history TO authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT SELECT ON public.notification_preferences TO authenticated;

-- Helper predicates for fail-closed RLS (owner OR explicit permission grant)
-- Note: `enquiries_shop_read` updated so unpermitted STAFF/MANAGER cannot read customer PII directly.
DROP POLICY IF EXISTS "enquiries_shop_read" ON public.enquiries;
DROP POLICY IF EXISTS "enquiries_customer_read" ON public.enquiries;

CREATE POLICY "enquiries_customer_read" ON public.enquiries
    FOR SELECT TO authenticated
    USING (customer_id = auth.uid());

CREATE POLICY "enquiries_shop_read" ON public.enquiries
    FOR SELECT TO authenticated
    USING (
        public.has_shop_permission(shop_id, 'enquiries.read')
        OR public.has_shop_permission(shop_id, 'quotations.read')
        OR public.has_platform_permission('audit.read')
    );

-- Harden quotations SELECT policy: hide seller drafts from customers, fail-closed for unpermitted staff
DROP POLICY IF EXISTS "quotations_customer_or_shop_read" ON public.quotations;
CREATE POLICY "quotations_customer_or_shop_read" ON public.quotations
    FOR SELECT TO authenticated
    USING (
        public.has_shop_permission(shop_id, 'quotations.read')
        OR (
            status <> 'draft'
            AND (
                customer_id = auth.uid()
                OR EXISTS (
                    SELECT 1 FROM public.enquiries e
                    WHERE e.id = quotations.enquiry_id
                      AND e.customer_id = auth.uid()
                )
            )
        )
        OR public.has_platform_permission('audit.read')
    );

-- custom_jewellery_requests SELECT policy
DROP POLICY IF EXISTS "cjr_customer_shop_admin_read" ON public.custom_jewellery_requests;
CREATE POLICY "cjr_customer_shop_admin_read" ON public.custom_jewellery_requests
    FOR SELECT TO authenticated
    USING (
        customer_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.enquiries e
            WHERE e.custom_request_id = custom_jewellery_requests.id
              AND (
                  public.has_shop_permission(e.shop_id, 'enquiries.read')
                  OR public.has_shop_permission(e.shop_id, 'quotations.read')
              )
        )
        OR public.has_platform_permission('audit.read')
    );

-- custom_request_attachments SELECT policy
DROP POLICY IF EXISTS "cra_customer_shop_admin_read" ON public.custom_request_attachments;
CREATE POLICY "cra_customer_shop_admin_read" ON public.custom_request_attachments
    FOR SELECT TO authenticated
    USING (
        customer_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.enquiries e
            WHERE e.custom_request_id = custom_request_attachments.custom_request_id
              AND (
                  public.has_shop_permission(e.shop_id, 'enquiries.read')
                  OR public.has_shop_permission(e.shop_id, 'quotations.read')
              )
        )
        OR public.has_platform_permission('audit.read')
    );

-- enquiry_internal_notes SELECT policy (Strictly seller-only + permitted admin; ZERO customer access!)
DROP POLICY IF EXISTS "ein_shop_admin_read_only" ON public.enquiry_internal_notes;
CREATE POLICY "ein_shop_admin_read_only" ON public.enquiry_internal_notes
    FOR SELECT TO authenticated
    USING (
        public.has_shop_permission(shop_id, 'enquiries.read')
        OR public.has_shop_permission(shop_id, 'quotations.read')
        OR public.has_platform_permission('audit.read')
    );

-- enquiry_status_history SELECT policy
DROP POLICY IF EXISTS "esh_customer_shop_admin_read" ON public.enquiry_status_history;
CREATE POLICY "esh_customer_shop_admin_read" ON public.enquiry_status_history
    FOR SELECT TO authenticated
    USING (
        (
            enquiry_id IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.enquiries e
                WHERE e.id = enquiry_status_history.enquiry_id
                  AND (
                      e.customer_id = auth.uid()
                      OR public.has_shop_permission(e.shop_id, 'enquiries.read')
                      OR public.has_shop_permission(e.shop_id, 'quotations.read')
                  )
            )
        )
        OR (
            custom_request_id IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.custom_jewellery_requests cjr
                WHERE cjr.id = enquiry_status_history.custom_request_id
                  AND (
                      cjr.customer_id = auth.uid()
                      OR EXISTS (
                          SELECT 1 FROM public.enquiries e
                          WHERE e.custom_request_id = cjr.id
                            AND (
                                public.has_shop_permission(e.shop_id, 'enquiries.read')
                                OR public.has_shop_permission(e.shop_id, 'quotations.read')
                            )
                      )
                  )
            )
        )
        OR public.has_platform_permission('audit.read')
    );

-- enquiry_reports SELECT policy
DROP POLICY IF EXISTS "er_reporter_or_admin_read" ON public.enquiry_reports;
CREATE POLICY "er_reporter_or_admin_read" ON public.enquiry_reports
    FOR SELECT TO authenticated
    USING (
        reported_by = auth.uid()
        OR public.has_platform_permission('audit.read')
        OR public.has_platform_permission('shops.manage')
    );

-- quotation_status_history SELECT policy (mirrors quotation visibility & hides drafts from customer)
DROP POLICY IF EXISTS "qsh_authorized_read" ON public.quotation_status_history;
CREATE POLICY "qsh_authorized_read" ON public.quotation_status_history
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.quotations q
            WHERE q.id = quotation_status_history.quotation_id
              AND (
                  public.has_shop_permission(q.shop_id, 'quotations.read')
                  OR (
                      q.status <> 'draft'
                      AND (
                          q.customer_id = auth.uid()
                          OR EXISTS (
                              SELECT 1 FROM public.enquiries e
                              WHERE e.id = q.enquiry_id
                                AND e.customer_id = auth.uid()
                          )
                      )
                  )
                  OR public.has_platform_permission('audit.read')
              )
        )
    );

-- notifications & notification_preferences SELECT policies (strictly own notifications)
DROP POLICY IF EXISTS "notifications_self_read" ON public.notifications;
CREATE POLICY "notifications_self_read" ON public.notifications
    FOR SELECT TO authenticated
    USING (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS "notification_preferences_self_read" ON public.notification_preferences;
CREATE POLICY "notification_preferences_self_read" ON public.notification_preferences
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());
