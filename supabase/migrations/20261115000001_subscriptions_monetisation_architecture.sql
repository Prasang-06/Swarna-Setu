-- =============================================================================
-- AURIVON — MODULE 11: SUBSCRIPTIONS & MONETISATION ARCHITECTURE
-- Migration: 20261115000001_subscriptions_monetisation_architecture.sql
--
-- Capabilities:
-- 1. Database-backed subscription plans with configurable intervals, pricing,
--    grace periods, and structured JSONB entitlements.
-- 2. Shop subscriptions with strict shop scoping and lifecycle states
--    (pending, trialing, active, past_due, grace_period, suspended, cancelled, expired).
-- 3. Detailed subscription history recording status transitions, actors, and reasons.
-- 4. Subscription billing invoices and provider-agnostic payment attempt records.
-- 5. Auditable administrative adjustments (grace extensions, fee waivers, status overrides).
-- 6. Enforces PostgreSQL Row-Level Security (RLS) with shop isolation and admin RBAC.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SUBSCRIPTION PLANS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    billing_interval TEXT NOT NULL DEFAULT 'monthly',
    currency TEXT NOT NULL DEFAULT 'INR',
    price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    introductory_price NUMERIC(12, 2),
    trial_period_days INT NOT NULL DEFAULT 0,
    grace_period_days INT NOT NULL DEFAULT 7,
    status TEXT NOT NULL DEFAULT 'draft',
    is_public BOOLEAN NOT NULL DEFAULT true,
    version INT NOT NULL DEFAULT 1,
    entitlements JSONB NOT NULL DEFAULT '{}'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_plan_billing_interval CHECK (
        billing_interval IN ('monthly', 'quarterly', 'annual', 'lifetime', 'custom')
    ),
    CONSTRAINT chk_plan_status CHECK (
        status IN ('draft', 'active', 'inactive', 'archived')
    ),
    CONSTRAINT chk_plan_price CHECK (price >= 0),
    CONSTRAINT chk_plan_trial_days CHECK (trial_period_days >= 0),
    CONSTRAINT chk_plan_grace_days CHECK (grace_period_days >= 0)
);

CREATE INDEX IF NOT EXISTS idx_subscription_plans_code ON public.subscription_plans (code);
CREATE INDEX IF NOT EXISTS idx_subscription_plans_status ON public.subscription_plans (status, is_public);

-- -----------------------------------------------------------------------------
-- 2. SHOP SUBSCRIPTIONS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'pending',
    billing_interval TEXT NOT NULL DEFAULT 'monthly',
    current_period_start TIMESTAMPTZ NOT NULL DEFAULT now(),
    current_period_end TIMESTAMPTZ NOT NULL,
    trial_ends_at TIMESTAMPTZ,
    grace_period_ends_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
    ended_at TIMESTAMPTZ,
    custom_entitlements JSONB,
    auto_renew BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_shop_subscription_status CHECK (
        status IN ('pending', 'trialing', 'active', 'past_due', 'grace_period', 'suspended', 'cancelled', 'expired')
    ),
    CONSTRAINT chk_shop_subscription_interval CHECK (
        billing_interval IN ('monthly', 'quarterly', 'annual', 'lifetime', 'custom')
    )
);

CREATE INDEX IF NOT EXISTS idx_shop_subscriptions_shop ON public.shop_subscriptions (shop_id);
CREATE INDEX IF NOT EXISTS idx_shop_subscriptions_status ON public.shop_subscriptions (status);
CREATE INDEX IF NOT EXISTS idx_shop_subscriptions_period_end ON public.shop_subscriptions (current_period_end);

-- -----------------------------------------------------------------------------
-- 3. SUBSCRIPTION HISTORY
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id UUID NOT NULL REFERENCES public.shop_subscriptions(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT NOT NULL,
    from_plan_id UUID REFERENCES public.subscription_plans(id) ON DELETE SET NULL,
    to_plan_id UUID REFERENCES public.subscription_plans(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_type TEXT NOT NULL DEFAULT 'system',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_sub_hist_actor_type CHECK (
        actor_type IN ('system', 'admin', 'seller')
    )
);

CREATE INDEX IF NOT EXISTS idx_subscription_history_subscription ON public.subscription_history (subscription_id);
CREATE INDEX IF NOT EXISTS idx_subscription_history_shop ON public.subscription_history (shop_id);

-- -----------------------------------------------------------------------------
-- 4. SUBSCRIPTION INVOICES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number TEXT NOT NULL UNIQUE,
    subscription_id UUID NOT NULL REFERENCES public.shop_subscriptions(id) ON DELETE RESTRICT,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    amount NUMERIC(12, 2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    period_start TIMESTAMPTZ NOT NULL,
    period_end TIMESTAMPTZ NOT NULL,
    due_date TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    paid_at TIMESTAMPTZ,
    billing_reason TEXT NOT NULL DEFAULT 'recurring_renewal',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_sub_invoice_status CHECK (
        status IN ('draft', 'open', 'paid', 'uncollectible', 'void')
    ),
    CONSTRAINT chk_sub_invoice_reason CHECK (
        billing_reason IN ('initial_activation', 'recurring_renewal', 'upgrade', 'downgrade', 'manual_adjustment')
    ),
    CONSTRAINT chk_sub_invoice_amount CHECK (amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sub_invoices_subscription ON public.subscription_invoices (subscription_id);
CREATE INDEX IF NOT EXISTS idx_sub_invoices_shop ON public.subscription_invoices (shop_id);
CREATE INDEX IF NOT EXISTS idx_sub_invoices_status ON public.subscription_invoices (status);

-- -----------------------------------------------------------------------------
-- 5. SUBSCRIPTION PAYMENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES public.subscription_invoices(id) ON DELETE RESTRICT,
    subscription_id UUID NOT NULL REFERENCES public.shop_subscriptions(id) ON DELETE RESTRICT,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    payment_reference TEXT NOT NULL UNIQUE,
    amount NUMERIC(12, 2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    provider TEXT NOT NULL DEFAULT 'mock_billing_gateway',
    provider_payment_id TEXT,
    provider_order_id TEXT,
    provider_signature TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    settlement_type TEXT NOT NULL DEFAULT 'test_gateway',
    manual_reference TEXT,
    manual_notes TEXT,
    manual_verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    manual_verified_at TIMESTAMPTZ,
    failure_reason TEXT,
    idempotency_key TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_sub_payment_status CHECK (
        status IN ('pending', 'authorized', 'captured', 'failed', 'refunded')
    ),
    CONSTRAINT chk_sub_settlement_type CHECK (
        settlement_type IN ('manual_bank_transfer', 'test_gateway', 'admin_waiver', 'mock_gateway')
    ),
    CONSTRAINT chk_sub_payment_amount CHECK (amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sub_payments_invoice ON public.subscription_payments (invoice_id);
CREATE INDEX IF NOT EXISTS idx_sub_payments_subscription ON public.subscription_payments (subscription_id);
CREATE INDEX IF NOT EXISTS idx_sub_payments_shop ON public.subscription_payments (shop_id);
CREATE INDEX IF NOT EXISTS idx_sub_payments_ref ON public.subscription_payments (payment_reference);

-- -----------------------------------------------------------------------------
-- 6. SUBSCRIPTION ADJUSTMENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id UUID NOT NULL REFERENCES public.shop_subscriptions(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    adjustment_type TEXT NOT NULL,
    reason TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    authorized_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_sub_adj_type CHECK (
        adjustment_type IN ('grace_extension', 'waiver', 'credit', 'status_override', 'entitlement_override')
    )
);

CREATE INDEX IF NOT EXISTS idx_sub_adjustments_subscription ON public.subscription_adjustments (subscription_id);
CREATE INDEX IF NOT EXISTS idx_sub_adjustments_shop ON public.subscription_adjustments (shop_id);

-- -----------------------------------------------------------------------------
-- 7. SEED BASELINE CONFIGURABLE SUBSCRIPTION PLANS
-- -----------------------------------------------------------------------------
INSERT INTO public.subscription_plans (
    code, name, description, billing_interval, currency, price, introductory_price, trial_period_days, grace_period_days, status, is_public, entitlements
) VALUES
(
    'starter_pilot',
    'Starter Pilot Plan',
    'Introductory pilot plan for verified jewellery showrooms with core discovery listing benefits.',
    'monthly',
    'INR',
    1500.00,
    500.00,
    0,
    7,
    'active',
    true,
    '{"maxActiveListings": 50, "maxStaffAccounts": 3, "maxBranches": 1, "allowBulkImport": false, "allowAdvancedAnalytics": false, "allowCustomStorefront": false, "allowFeaturedPromotions": false}'::jsonb
),
(
    'standard_atelier',
    'Standard Atelier Plan',
    'Comprehensive catalogue scale, multi-staff delegation, and branch management for established jewellers.',
    'monthly',
    'INR',
    3500.00,
    NULL,
    14,
    7,
    'active',
    true,
    '{"maxActiveListings": 250, "maxStaffAccounts": 10, "maxBranches": 3, "allowBulkImport": true, "allowAdvancedAnalytics": true, "allowCustomStorefront": true, "allowFeaturedPromotions": false}'::jsonb
),
(
    'heritage_enterprise',
    'Heritage Enterprise Plan',
    'Unlimited catalogue volume, wide branch networks, dedicated concierge support, and premium marketplace placement.',
    'annual',
    'INR',
    36000.00,
    NULL,
    0,
    14,
    'active',
    true,
    '{"maxActiveListings": 10000, "maxStaffAccounts": 50, "maxBranches": 20, "allowBulkImport": true, "allowAdvancedAnalytics": true, "allowCustomStorefront": true, "allowFeaturedPromotions": true}'::jsonb
)
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans FORCE ROW LEVEL SECURITY;

ALTER TABLE public.shop_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_history FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_payments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.subscription_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_adjustments FORCE ROW LEVEL SECURITY;

-- Plan Read Policy: Anyone can view active public plans
DROP POLICY IF EXISTS "subscription_plans_public_read" ON public.subscription_plans;
CREATE POLICY "subscription_plans_public_read" ON public.subscription_plans
    FOR SELECT TO authenticated, anon
    USING (status = 'active' AND is_public = true);

-- Shop Subscription Read Policy: Shop members can read their own shop's subscription
DROP POLICY IF EXISTS "shop_subscriptions_member_read" ON public.shop_subscriptions;
CREATE POLICY "shop_subscriptions_member_read" ON public.shop_subscriptions
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT user_id FROM public.shop_memberships
            WHERE shop_id = shop_subscriptions.shop_id AND status = 'active'
        )
    );

-- Subscription Invoices Read Policy
DROP POLICY IF EXISTS "subscription_invoices_member_read" ON public.subscription_invoices;
CREATE POLICY "subscription_invoices_member_read" ON public.subscription_invoices
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT user_id FROM public.shop_memberships
            WHERE shop_id = subscription_invoices.shop_id AND status = 'active'
        )
    );

-- Subscription Payments Read Policy
DROP POLICY IF EXISTS "subscription_payments_member_read" ON public.subscription_payments;
CREATE POLICY "subscription_payments_member_read" ON public.subscription_payments
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT user_id FROM public.shop_memberships
            WHERE shop_id = subscription_payments.shop_id AND status = 'active'
        )
    );

-- Subscription History Read Policy
DROP POLICY IF EXISTS "subscription_history_member_read" ON public.subscription_history;
CREATE POLICY "subscription_history_member_read" ON public.subscription_history
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT user_id FROM public.shop_memberships
            WHERE shop_id = subscription_history.shop_id AND status = 'active'
        )
    );

-- Subscription Adjustments Read Policy
DROP POLICY IF EXISTS "subscription_adjustments_member_read" ON public.subscription_adjustments;
CREATE POLICY "subscription_adjustments_member_read" ON public.subscription_adjustments
    FOR SELECT TO authenticated
    USING (
        auth.uid() IN (
            SELECT user_id FROM public.shop_memberships
            WHERE shop_id = subscription_adjustments.shop_id AND status = 'active'
        )
    );

-- Grant appropriate permissions
GRANT SELECT ON public.subscription_plans TO authenticated, anon;
GRANT SELECT ON public.shop_subscriptions TO authenticated;
GRANT SELECT ON public.subscription_invoices TO authenticated;
GRANT SELECT ON public.subscription_payments TO authenticated;
GRANT SELECT ON public.subscription_history TO authenticated;
GRANT SELECT ON public.subscription_adjustments TO authenticated;

