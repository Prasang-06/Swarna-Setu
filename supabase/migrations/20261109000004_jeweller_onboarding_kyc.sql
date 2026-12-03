-- =============================================================================
-- Migration: 20261109000004_jeweller_onboarding_kyc.sql
-- Module: 04A — Jeweller Shop Onboarding & Private KYC Document Ingestion
-- Date: 2026-11-09
-- Description:
--   1. Adds tenant-isolated private `shop_onboarding_applications` table (1:1
--      with `shops`) storing structured compliance metadata (GSTIN, PAN, BIS
--      hallmark licence info), registered business address, contact details,
--      draft step state, and declaration acceptance without exposing sensitive
--      fields on public `shops` PostgREST queries.
--   2. Adds private `shop_kyc_documents` metadata ledger tied to private
--      Supabase Storage bucket `private-kyc-documents` (`public: false`).
--   3. Enforces duplicate GSTIN / PAN prevention across active/pending showrooms
--      while allowing re-application when a previous application is `rejected`.
--   4. Hardens `public.shops` against direct client status tampering and adds
--      explicit `shop.kyc.read` / `shop.kyc.manage` permissions.
--   5. Keeps business compliance policy open & configurable via
--      `platform_settings['onboarding.kyc_policy']` (Decisions 01, 13, 23).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SELF-CONTAINED UPDATED_AT TRIGGER HELPER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_onboarding_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 2. PRIVATE SHOP ONBOARDING APPLICATIONS (1:1 WITH SHOPS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_onboarding_applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL UNIQUE REFERENCES public.shops(id) ON DELETE CASCADE,
    applicant_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    current_step INT NOT NULL DEFAULT 1,
    application_state TEXT NOT NULL DEFAULT 'draft',
    legal_business_name TEXT,
    trade_display_name TEXT NOT NULL,
    business_entity_type TEXT,
    gstin TEXT,
    pan TEXT,
    bis_hallmark_license TEXT,
    bis_hallmark_authority TEXT,
    bis_hallmark_valid_until DATE,
    registered_address_line1 TEXT,
    registered_address_line2 TEXT,
    locality TEXT,
    city TEXT DEFAULT 'Nagpur',
    state TEXT DEFAULT 'Maharashtra',
    pincode TEXT,
    contact_person_name TEXT,
    contact_phone TEXT,
    contact_email TEXT,
    website_url TEXT,
    business_summary TEXT,
    onboarding_notes TEXT,
    declaration_accepted BOOLEAN NOT NULL DEFAULT false,
    declaration_accepted_at TIMESTAMPTZ,
    draft_saved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_soa_current_step CHECK (current_step BETWEEN 1 AND 4),
    CONSTRAINT chk_soa_application_state CHECK (
        application_state IN ('draft', 'submitted', 'under_review', 'verified', 'rejected', 'suspended')
    ),
    CONSTRAINT chk_soa_business_entity_type CHECK (
        business_entity_type IS NULL OR business_entity_type IN (
            'proprietorship',
            'partnership',
            'llp',
            'private_limited',
            'public_limited',
            'huf',
            'other'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_shop_onboarding_apps_state
    ON public.shop_onboarding_applications(application_state, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_shop_onboarding_apps_applicant
    ON public.shop_onboarding_applications(applicant_user_id);

-- Duplicate GSTIN / PAN prevention across active/pending/submitted/verified showrooms
CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_onboarding_gstin_active
    ON public.shop_onboarding_applications (UPPER(TRIM(gstin)))
    WHERE gstin IS NOT NULL AND TRIM(gstin) <> '' AND application_state <> 'rejected';

CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_onboarding_pan_active
    ON public.shop_onboarding_applications (UPPER(TRIM(pan)))
    WHERE pan IS NOT NULL AND TRIM(pan) <> '' AND application_state <> 'rejected';

DROP TRIGGER IF EXISTS trg_shop_onboarding_apps_updated_at ON public.shop_onboarding_applications;
CREATE TRIGGER trg_shop_onboarding_apps_updated_at
    BEFORE UPDATE ON public.shop_onboarding_applications
    FOR EACH ROW EXECUTE FUNCTION public.touch_onboarding_updated_at();

-- -----------------------------------------------------------------------------
-- 3. PRIVATE KYC DOCUMENT METADATA LEDGER
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_kyc_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    application_id UUID REFERENCES public.shop_onboarding_applications(id) ON DELETE CASCADE,
    document_type TEXT NOT NULL,
    document_title TEXT,
    document_reference TEXT,
    storage_bucket TEXT NOT NULL DEFAULT 'private-kyc-documents',
    storage_object_path TEXT NOT NULL UNIQUE,
    retrieval_path TEXT NOT NULL UNIQUE,
    original_file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes INT NOT NULL,
    sha256_checksum TEXT NOT NULL,
    uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'uploaded',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_kyc_document_type CHECK (
        document_type IN (
            'gst_certificate',
            'pan_card',
            'bis_hallmark_license',
            'business_registration',
            'address_proof',
            'proprietor_identity',
            'authorization_letter',
            'other'
        )
    ),
    CONSTRAINT chk_kyc_storage_bucket CHECK (storage_bucket = 'private-kyc-documents'),
    CONSTRAINT chk_kyc_mime_type CHECK (
        mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
    ),
    CONSTRAINT chk_kyc_file_size_pos CHECK (file_size_bytes > 0),
    CONSTRAINT chk_kyc_sha256_len CHECK (char_length(sha256_checksum) = 64),
    CONSTRAINT chk_kyc_doc_status CHECK (status IN ('uploaded', 'archived'))
);

CREATE INDEX IF NOT EXISTS idx_shop_kyc_documents_shop_status
    ON public.shop_kyc_documents(shop_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shop_kyc_documents_application
    ON public.shop_kyc_documents(application_id);

DROP TRIGGER IF EXISTS trg_shop_kyc_documents_updated_at ON public.shop_kyc_documents;
CREATE TRIGGER trg_shop_kyc_documents_updated_at
    BEFORE UPDATE ON public.shop_kyc_documents
    FOR EACH ROW EXECUTE FUNCTION public.touch_onboarding_updated_at();

-- -----------------------------------------------------------------------------
-- 4. HARDEN `public.shops` AGAINST DIRECT CLIENT STATUS TAMPERING
-- -----------------------------------------------------------------------------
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
-- 5. STRICT RLS, FORCE RLS & PRIVILEGE REVOKES ON ONBOARDING & KYC TABLES
-- -----------------------------------------------------------------------------
ALTER TABLE public.shop_onboarding_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_onboarding_applications FORCE ROW LEVEL SECURITY;

ALTER TABLE public.shop_kyc_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_kyc_documents FORCE ROW LEVEL SECURITY;

-- Block all direct client writes and anonymous reads; mutations occur via trusted Server Actions.
REVOKE INSERT, UPDATE, DELETE ON public.shop_onboarding_applications FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.shop_kyc_documents FROM authenticated, anon;
REVOKE SELECT ON public.shop_onboarding_applications FROM anon;
REVOKE SELECT ON public.shop_kyc_documents FROM anon;

-- Strict SELECT isolation: ONLY active shop owner, explicitly delegated KYC staff, or verification/manage admins.
-- Ordinary `staff` without explicit `shop.kyc.read` grant CANNOT read private KYC metadata or compliance numbers.
DROP POLICY IF EXISTS "shop_onboarding_apps_owner_or_admin_read" ON public.shop_onboarding_applications;
CREATE POLICY "shop_onboarding_apps_owner_or_admin_read" ON public.shop_onboarding_applications
    FOR SELECT TO authenticated
    USING (
        public.is_shop_owner(shop_id)
        OR public.has_shop_permission(shop_id, 'shop.kyc.read')
        OR public.has_platform_permission('shops.verify')
        OR public.has_platform_permission('shops.manage')
    );

DROP POLICY IF EXISTS "shop_kyc_docs_owner_or_admin_read" ON public.shop_kyc_documents;
CREATE POLICY "shop_kyc_docs_owner_or_admin_read" ON public.shop_kyc_documents
    FOR SELECT TO authenticated
    USING (
        public.is_shop_owner(shop_id)
        OR public.has_shop_permission(shop_id, 'shop.kyc.read')
        OR public.has_platform_permission('shops.verify')
        OR public.has_platform_permission('shops.manage')
    );

-- -----------------------------------------------------------------------------
-- 6. SEED SHOP KYC PERMISSIONS & CONFIGURABLE POLICY BASELINE
-- -----------------------------------------------------------------------------
INSERT INTO public.shop_permissions (code, description) VALUES
    ('shop.kyc.read', 'Read private showroom onboarding application and KYC documents'),
    ('shop.kyc.manage', 'Edit onboarding drafts, upload KYC documents, and submit application')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.platform_settings (key, value, description, is_secret)
VALUES (
    'onboarding.kyc_policy',
    '{
        "bucketName": "private-kyc-documents",
        "maxFileSizeBytes": 5242880,
        "maxDocumentsPerShop": 12,
        "allowedMimeTypes": ["application/pdf", "image/jpeg", "image/png", "image/webp"],
        "mandatoryDocumentTypes": [],
        "requireAdminVerificationForActivation": true,
        "policyStatus": "pending_decision_01_13_23"
    }'::jsonb,
    'Configurable jeweller onboarding & private KYC ingestion limits while Decisions 01, 13, and 23 remain open.',
    false
)
ON CONFLICT (key) DO NOTHING;

-- Guarantee private Supabase Storage bucket exists with public = false
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'buckets'
    ) THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'private-kyc-documents',
            'private-kyc-documents',
            false,
            5242880,
            ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
        )
        ON CONFLICT (id) DO UPDATE SET
            public = false;
    END IF;
END $$;
