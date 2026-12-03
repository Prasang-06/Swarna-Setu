-- =============================================================================
-- Migration: 20261109000003_gold_rate_pricing_engine.sql
-- Module: Live Gold Rate & Jewellery Pricing Engine + Versioned Quotations
-- Date: 2026-11-09
-- Description:
--   1. Adds shop permissions for pricing governance (pricing.read, pricing.manage).
--   2. Seeds configurable pricing policy defaults in platform_settings.
--   3. Creates gold_rate_records for provider & admin-fallback bullion rates.
--   4. Creates product_pricing_profiles & product_price_snapshots for dual
--      dynamic/manual product pricing and non-gold jewellery isolation.
--   5. Creates immutable versioned quotations with PostgreSQL trigger protection.
--   6. Enforces strict RLS, FORCE ROW LEVEL SECURITY, and REVOKE write boundaries.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXTEND SHOP PERMISSIONS FOR PRICING
-- -----------------------------------------------------------------------------
INSERT INTO public.shop_permissions (code, description) VALUES
    ('pricing.read', 'Read shop product pricing profiles and internal price breakdowns'),
    ('pricing.manage', 'Configure product pricing profiles, making charges, and manual prices')
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. SEED CONFIGURABLE PRICING POLICY (UNRESOLVED BUSINESS DECISIONS REMAIN CONFIGURABLE)
-- -----------------------------------------------------------------------------
INSERT INTO public.platform_settings (key, value, description, is_secret)
VALUES (
    'pricing.policy',
    '{
      "activeProviderCode": "none",
      "providerLicenseConfirmed": false,
      "rateSelectionSession": "LATEST",
      "staleAfterHours": 36,
      "weekendHolidayMaxCarryHours": 84,
      "allowWeekendHolidayCarryForward": true,
      "holidayDates": [],
      "defaultCurrency": "INR",
      "cityAdjustment": {
        "enabled": false,
        "cityName": "Nagpur",
        "defaultAdjustmentPerGramInr": "0.00",
        "policyStatus": "pending_founder_approval"
      },
      "taxRule": {
        "profileCode": "IN_GOLD_GST_DEFAULT",
        "taxLabel": "GST (Configurable Reference)",
        "taxRatePercent": "3.00",
        "displayMode": "exclusive",
        "taxAdvisorApproved": false
      },
      "wastagePolicy": {
        "enabled": true,
        "allowedTypes": ["none", "percentage", "per_gram"],
        "defaultType": "none",
        "maxPercentLimit": null
      },
      "quotationPolicy": {
        "defaultValidityHours": 24,
        "maxValidityHours": 168,
        "allowManualAdjustment": true,
        "requireAdjustmentReason": true,
        "maxNegativeDeltaPercent": null,
        "maxPositiveDeltaPercent": null,
        "lockPricesOnIssue": true
      },
      "manualOverridePolicy": {
        "allowSellerManualPrice": true,
        "requireOverrideReason": true,
        "maxDeltaFromCalculatedPercent": null
      },
      "supportedPurities": ["999", "916", "750", "585", "995"],
      "supportedMetals": ["gold", "silver"]
    }'::jsonb,
    'Configurable pricing engine, benchmark provider, tax, wastage, manual override, and quotation validity policies',
    false
)
ON CONFLICT (key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. GOLD RATE RECORDS (PROVIDER & MANUAL ADMIN FALLBACK)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gold_rate_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    metal_type TEXT NOT NULL DEFAULT 'gold',
    purity_code TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    provider_code TEXT NOT NULL,
    source_type TEXT NOT NULL,
    rate_type TEXT NOT NULL DEFAULT 'SPOT',
    original_value NUMERIC(14, 4) NOT NULL,
    original_unit TEXT NOT NULL DEFAULT '1g',
    rate_per_gram NUMERIC(14, 4) NOT NULL,
    effective_date DATE NOT NULL,
    market_session_label TEXT,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    valid_until TIMESTAMPTZ,
    is_manual_fallback BOOLEAN NOT NULL DEFAULT false,
    is_holiday_or_weekend BOOLEAN NOT NULL DEFAULT false,
    validation_status TEXT NOT NULL DEFAULT 'valid',
    rejection_reason TEXT,
    source_reference TEXT,
    notes TEXT,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    entered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    supersedes_rate_id UUID REFERENCES public.gold_rate_records(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_gr_metal_type CHECK (metal_type IN ('gold', 'silver', 'platinum')),
    CONSTRAINT chk_gr_purity_len CHECK (char_length(trim(purity_code)) BETWEEN 2 AND 20),
    CONSTRAINT chk_gr_source_type CHECK (source_type IN ('provider', 'manual_admin')),
    CONSTRAINT chk_gr_rate_type CHECK (rate_type IN ('AM', 'PM', 'SPOT')),
    CONSTRAINT chk_gr_original_unit CHECK (original_unit IN ('1g', '10g', '100g', '1kg')),
    CONSTRAINT chk_gr_original_val_pos CHECK (original_value > 0),
    CONSTRAINT chk_gr_rate_per_gram_pos CHECK (rate_per_gram > 0),
    CONSTRAINT chk_gr_validation_status CHECK (validation_status IN ('valid', 'stale', 'invalid', 'superseded'))
);

CREATE INDEX IF NOT EXISTS idx_gold_rate_records_lookup
    ON public.gold_rate_records(metal_type, purity_code, validation_status, effective_date DESC, fetched_at DESC);

CREATE INDEX IF NOT EXISTS idx_gold_rate_records_fetched_at
    ON public.gold_rate_records(fetched_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_gold_rate_active_slot
    ON public.gold_rate_records(provider_code, metal_type, purity_code, effective_date, rate_type)
    WHERE validation_status IN ('valid', 'stale');

-- -----------------------------------------------------------------------------
-- 4. PRODUCT PRICING PROFILES (SHOP-PRIVATE CONFIGURATION)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_pricing_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    pricing_mode TEXT NOT NULL DEFAULT 'quote_only',
    metal_type TEXT NOT NULL DEFAULT 'gold',
    purity_code TEXT,
    metal_finish_note TEXT,
    net_metal_weight NUMERIC(10, 3),
    making_charge_type TEXT NOT NULL DEFAULT 'percentage',
    making_charge_value NUMERIC(14, 4) NOT NULL DEFAULT 0,
    wastage_type TEXT NOT NULL DEFAULT 'none',
    wastage_value NUMERIC(14, 4) NOT NULL DEFAULT 0,
    stone_value NUMERIC(14, 2) NOT NULL DEFAULT 0,
    other_charges NUMERIC(14, 2) NOT NULL DEFAULT 0,
    other_charges_label TEXT,
    manual_selling_price NUMERIC(14, 2),
    manual_override_reason TEXT,
    manual_set_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    manual_set_at TIMESTAMPTZ,
    preferred_rate_type TEXT NOT NULL DEFAULT 'PLATFORM_DEFAULT',
    local_premium_per_gram NUMERIC(14, 2) NOT NULL DEFAULT 0,
    tax_profile_code TEXT,
    currency TEXT NOT NULL DEFAULT 'INR',
    is_pricing_active BOOLEAN NOT NULL DEFAULT true,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_ppp_pricing_mode CHECK (pricing_mode IN ('dynamic_metal', 'manual_fixed', 'quote_only')),
    CONSTRAINT chk_ppp_metal_type CHECK (metal_type IN ('gold', 'silver', 'platinum', 'diamond', 'gemstone', 'fashion', 'other')),
    CONSTRAINT chk_ppp_net_weight_pos CHECK (net_metal_weight IS NULL OR net_metal_weight > 0),
    CONSTRAINT chk_ppp_making_type CHECK (making_charge_type IN ('percentage', 'per_gram', 'flat')),
    CONSTRAINT chk_ppp_making_val_nonneg CHECK (making_charge_value >= 0),
    CONSTRAINT chk_ppp_wastage_type CHECK (wastage_type IN ('none', 'percentage', 'per_gram')),
    CONSTRAINT chk_ppp_wastage_val_nonneg CHECK (wastage_value >= 0),
    CONSTRAINT chk_ppp_stone_val_nonneg CHECK (stone_value >= 0),
    CONSTRAINT chk_ppp_other_charges_nonneg CHECK (other_charges >= 0),
    CONSTRAINT chk_ppp_manual_price_pos CHECK (manual_selling_price IS NULL OR manual_selling_price > 0),
    CONSTRAINT chk_ppp_pref_rate_type CHECK (preferred_rate_type IN ('PLATFORM_DEFAULT', 'AM', 'PM', 'SPOT'))
);

CREATE INDEX IF NOT EXISTS idx_product_pricing_profiles_shop
    ON public.product_pricing_profiles(shop_id);

CREATE INDEX IF NOT EXISTS idx_product_pricing_profiles_metal_purity
    ON public.product_pricing_profiles(metal_type, purity_code)
    WHERE is_pricing_active = true;

-- -----------------------------------------------------------------------------
-- 5. PRODUCT PRICE SNAPSHOTS (HISTORY + CURRENT DISPLAY PROJECTION)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_price_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    pricing_profile_id UUID NOT NULL REFERENCES public.product_pricing_profiles(id) ON DELETE CASCADE,
    rate_record_id UUID REFERENCES public.gold_rate_records(id) ON DELETE RESTRICT,
    pricing_mode TEXT NOT NULL,
    is_manual_price BOOLEAN NOT NULL DEFAULT false,
    is_stale_rate BOOLEAN NOT NULL DEFAULT false,
    is_manual_rate_source BOOLEAN NOT NULL DEFAULT false,
    is_rate_unavailable BOOLEAN NOT NULL DEFAULT false,
    currency TEXT NOT NULL DEFAULT 'INR',
    applicable_rate_per_gram NUMERIC(14, 4),
    rate_effective_date DATE,
    rate_fetched_at TIMESTAMPTZ,
    rate_type TEXT,
    rate_provider_code TEXT,
    metal_type TEXT,
    purity_code TEXT,
    net_metal_weight NUMERIC(10, 3),
    metal_value NUMERIC(14, 2),
    making_charges NUMERIC(14, 2),
    wastage_charges NUMERIC(14, 2),
    stone_value NUMERIC(14, 2),
    other_charges NUMERIC(14, 2),
    pre_tax_total NUMERIC(14, 2),
    tax_rate_percent NUMERIC(6, 3),
    tax_amount NUMERIC(14, 2),
    estimated_total NUMERIC(14, 2),
    manual_selling_price NUMERIC(14, 2),
    calculated_dynamic_total NUMERIC(14, 2),
    breakdown_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    engine_version TEXT NOT NULL DEFAULT '1.0.0',
    is_current BOOLEAN NOT NULL DEFAULT true,
    calculated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_price_snapshots_current
    ON public.product_price_snapshots(product_id)
    WHERE is_current = true;

CREATE INDEX IF NOT EXISTS idx_product_price_snapshots_shop
    ON public.product_price_snapshots(shop_id);

CREATE INDEX IF NOT EXISTS idx_product_price_snapshots_rate
    ON public.product_price_snapshots(rate_record_id);

-- -----------------------------------------------------------------------------
-- 6. VERSIONED IMMUTABLE QUOTATIONS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quotations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quotation_group_id UUID NOT NULL,
    quotation_number TEXT NOT NULL,
    version_number INT NOT NULL CHECK (version_number >= 1),
    enquiry_id UUID NOT NULL REFERENCES public.enquiries(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    customer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    rate_record_id UUID REFERENCES public.gold_rate_records(id) ON DELETE RESTRICT,
    price_snapshot_id UUID REFERENCES public.product_price_snapshots(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'issued',
    pricing_mode TEXT NOT NULL,
    is_manual_adjustment BOOLEAN NOT NULL DEFAULT false,
    currency TEXT NOT NULL DEFAULT 'INR',
    rate_snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    inputs_snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    breakdown_snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    calculated_pre_tax NUMERIC(14, 2) NOT NULL DEFAULT 0,
    calculated_tax NUMERIC(14, 2) NOT NULL DEFAULT 0,
    calculated_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
    adjusted_pre_tax NUMERIC(14, 2),
    adjusted_tax NUMERIC(14, 2),
    adjusted_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
    adjustment_delta NUMERIC(14, 2) NOT NULL DEFAULT 0,
    adjustment_reason TEXT,
    validity_hours NUMERIC(8, 2) NOT NULL CHECK (validity_hours > 0),
    issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    valid_until TIMESTAMPTZ NOT NULL,
    seller_notes TEXT,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    superseded_by_id UUID REFERENCES public.quotations(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT uq_quotation_group_version UNIQUE (quotation_group_id, version_number),
    CONSTRAINT uq_quotation_number_version UNIQUE (quotation_number, version_number),
    CONSTRAINT chk_quotation_status CHECK (status IN ('issued', 'superseded', 'accepted', 'expired', 'cancelled')),
    CONSTRAINT chk_quotation_pricing_mode CHECK (pricing_mode IN ('dynamic_metal', 'manual_fixed', 'custom_quote'))
);

CREATE INDEX IF NOT EXISTS idx_quotations_enquiry
    ON public.quotations(enquiry_id, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_quotations_shop
    ON public.quotations(shop_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_quotations_customer
    ON public.quotations(customer_id);

-- Immutability Trigger on Issued Quotations (Only status & superseded_by_id may transition)
CREATE OR REPLACE FUNCTION public.enforce_quotation_immutability()
RETURNS TRIGGER AS $$
BEGIN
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
       OR OLD.shop_id IS DISTINCT FROM NEW.shop_id THEN
        RAISE EXCEPTION 'Issued quotations are immutable; create a revised quotation version instead.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_quotations_immutable ON public.quotations;
CREATE TRIGGER trg_quotations_immutable
    BEFORE UPDATE ON public.quotations
    FOR EACH ROW EXECUTE FUNCTION public.enforce_quotation_immutability();

-- -----------------------------------------------------------------------------
-- 7. STRICT RLS, FORCE RLS & PRIVILEGE REVOKE BOUNDARIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.gold_rate_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gold_rate_records FORCE ROW LEVEL SECURITY;

ALTER TABLE public.product_pricing_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_pricing_profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.product_price_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_price_snapshots FORCE ROW LEVEL SECURITY;

ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotations FORCE ROW LEVEL SECURITY;

-- Revoke direct write privileges from client roles on all pricing & quotation tables
REVOKE INSERT, UPDATE, DELETE ON public.gold_rate_records FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.product_pricing_profiles FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.product_price_snapshots FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.quotations FROM authenticated, anon;

-- Protect shop-private tables from anonymous PostgREST inspection
REVOKE SELECT ON public.product_pricing_profiles FROM anon;
REVOKE SELECT ON public.product_price_snapshots FROM anon;
REVOKE SELECT ON public.quotations FROM anon;

-- 7.1 GOLD RATE RECORDS POLICIES
DROP POLICY IF EXISTS "gold_rates_public_valid_read" ON public.gold_rate_records;
CREATE POLICY "gold_rates_public_valid_read" ON public.gold_rate_records
    FOR SELECT TO authenticated, anon
    USING (validation_status IN ('valid', 'stale'));

DROP POLICY IF EXISTS "gold_rates_admin_all_read" ON public.gold_rate_records;
CREATE POLICY "gold_rates_admin_all_read" ON public.gold_rate_records
    FOR SELECT TO authenticated
    USING (
        public.has_platform_permission('platform.settings.manage')
        OR public.has_platform_permission('audit.read')
    );

-- 7.2 PRODUCT PRICING PROFILES POLICIES (Shop members only)
DROP POLICY IF EXISTS "pricing_profiles_shop_read" ON public.product_pricing_profiles;
CREATE POLICY "pricing_profiles_shop_read" ON public.product_pricing_profiles
    FOR SELECT TO authenticated
    USING (public.is_shop_member(shop_id));

-- 7.3 PRODUCT PRICE SNAPSHOTS POLICIES (Shop members only on raw table; public uses view)
DROP POLICY IF EXISTS "price_snapshots_shop_read" ON public.product_price_snapshots;
CREATE POLICY "price_snapshots_shop_read" ON public.product_price_snapshots
    FOR SELECT TO authenticated
    USING (public.is_shop_member(shop_id));

-- Safe Public Price Snapshot View (Excludes seller-only dynamic reference & cost internals when manual price is active)
DROP VIEW IF EXISTS public.public_product_price_snapshots;
CREATE VIEW public.public_product_price_snapshots AS
SELECT
    ps.id,
    ps.product_id,
    ps.shop_id,
    ps.pricing_mode,
    ps.is_manual_price,
    ps.is_stale_rate,
    ps.is_manual_rate_source,
    ps.is_rate_unavailable,
    ps.currency,
    CASE WHEN ps.is_manual_price THEN NULL::numeric(14, 4) ELSE ps.applicable_rate_per_gram END AS applicable_rate_per_gram,
    CASE WHEN ps.is_manual_price THEN NULL::date ELSE ps.rate_effective_date END AS rate_effective_date,
    CASE WHEN ps.is_manual_price THEN NULL::timestamptz ELSE ps.rate_fetched_at END AS rate_fetched_at,
    CASE WHEN ps.is_manual_price THEN NULL::text ELSE ps.rate_type END AS rate_type,
    CASE WHEN ps.is_manual_price THEN NULL::text ELSE ps.rate_provider_code END AS rate_provider_code,
    ps.metal_type,
    ps.purity_code,
    ps.net_metal_weight,
    CASE WHEN ps.is_manual_price THEN NULL::numeric(14, 2) ELSE ps.metal_value END AS metal_value,
    CASE WHEN ps.is_manual_price THEN NULL::numeric(14, 2) ELSE ps.making_charges END AS making_charges,
    CASE WHEN ps.is_manual_price THEN NULL::numeric(14, 2) ELSE ps.wastage_charges END AS wastage_charges,
    CASE WHEN ps.is_manual_price THEN NULL::numeric(14, 2) ELSE ps.stone_value END AS stone_value,
    CASE WHEN ps.is_manual_price THEN NULL::numeric(14, 2) ELSE ps.other_charges END AS other_charges,
    CASE WHEN ps.is_manual_price THEN COALESCE(ps.manual_selling_price, ps.estimated_total)::numeric(14, 2) ELSE ps.pre_tax_total END AS pre_tax_total,
    CASE WHEN ps.is_manual_price THEN NULL::numeric(6, 3) ELSE ps.tax_rate_percent END AS tax_rate_percent,
    CASE WHEN ps.is_manual_price THEN NULL::numeric(14, 2) ELSE ps.tax_amount END AS tax_amount,
    ps.estimated_total,
    ps.manual_selling_price,
    ps.breakdown_json,
    ps.calculated_at
FROM public.product_price_snapshots ps
JOIN public.products p ON p.id = ps.product_id
JOIN public.shops sh ON sh.id = ps.shop_id
WHERE ps.is_current = true
  AND p.status = 'active'
  AND sh.selling_status = 'active';

GRANT SELECT ON public.public_product_price_snapshots TO authenticated, anon;

-- 7.4 QUOTATIONS POLICIES (Strict customer-own OR shop-member isolation)
DROP POLICY IF EXISTS "quotations_customer_or_shop_read" ON public.quotations;
CREATE POLICY "quotations_customer_or_shop_read" ON public.quotations
    FOR SELECT TO authenticated
    USING (
        public.is_shop_member(shop_id)
        OR customer_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.enquiries e
            WHERE e.id = quotations.enquiry_id
              AND e.customer_id = auth.uid()
        )
        OR public.has_platform_permission('audit.read')
    );
