-- =============================================================================
-- AURIVON — MODULE 09: ORDERS, PAYMENTS & FULFILMENT ARCHITECTURE
-- Migration: 20261113000001_orders_payments_fulfilment.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXTEND INVENTORY MOVEMENT TYPES FOR COMMERCE LIFECYCLE
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    ALTER TABLE public.inventory_movements
        DROP CONSTRAINT IF EXISTS inventory_movements_movement_type_check;
    ALTER TABLE public.inventory_movements
        ADD CONSTRAINT inventory_movements_movement_type_check CHECK (
            movement_type IN (
                'initial_seed',
                'restock',
                'manual_adjustment',
                'damage_loss',
                'branch_transfer_in',
                'branch_transfer_out',
                'reservation_hold',
                'reservation_release',
                'order_reservation',
                'order_fulfillment',
                'order_cancellation_release'
            )
        );
END $$;

-- -----------------------------------------------------------------------------
-- 2. ORDERS TABLE & QUOTATION CONVERSION LINK
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number TEXT NOT NULL UNIQUE,
    order_group_id UUID NULL,
    customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    quotation_id UUID NULL REFERENCES public.quotations(id) ON DELETE SET NULL,
    custom_request_id UUID NULL REFERENCES public.custom_jewellery_requests(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending_payment',
    currency TEXT NOT NULL DEFAULT 'INR',
    subtotal_amount NUMERIC(12, 2) NOT NULL,
    tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(12, 2) NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    fulfilment_type TEXT NOT NULL DEFAULT 'in_store_collection',
    branch_id UUID NULL REFERENCES public.shop_branches(id) ON DELETE RESTRICT,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_notes TEXT NULL,
    seller_notes TEXT NULL,
    cancellation_reason TEXT NULL,
    cancelled_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    cancelled_at TIMESTAMPTZ NULL,
    collection_pass_code TEXT NOT NULL UNIQUE,
    collected_at TIMESTAMPTZ NULL,
    collected_by_staff_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    idempotency_key TEXT NULL UNIQUE,
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_orders_status CHECK (
        status IN (
            'pending_payment',
            'payment_confirmed',
            'seller_accepted',
            'processing',
            'ready_for_collection',
            'completed',
            'cancelled',
            'payment_failed'
        )
    ),
    CONSTRAINT chk_orders_payment_status CHECK (
        payment_status IN (
            'unpaid',
            'pending',
            'paid',
            'partially_refunded',
            'refunded',
            'failed'
        )
    ),
    CONSTRAINT chk_orders_fulfilment_type CHECK (
        fulfilment_type IN ('in_store_collection', 'showroom_handover')
    ),
    CONSTRAINT chk_orders_amounts_non_negative CHECK (
        subtotal_amount >= 0 AND tax_amount >= 0 AND discount_amount >= 0 AND total_amount >= 0
    ),
    CONSTRAINT chk_orders_version_pos CHECK (version >= 1)
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON public.orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_shop_status_created ON public.orders(shop_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_group ON public.orders(order_group_id) WHERE order_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_quotation ON public.orders(quotation_id) WHERE quotation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_collection_pass ON public.orders(collection_pass_code);

-- Link quotation conversion back to order
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'quotations' AND column_name = 'converted_to_order_id'
    ) THEN
        ALTER TABLE public.quotations
            ADD COLUMN converted_to_order_id UUID NULL REFERENCES public.orders(id) ON DELETE SET NULL,
            ADD COLUMN converted_at TIMESTAMPTZ NULL;
        CREATE INDEX idx_quotations_converted_order ON public.quotations(converted_to_order_id) WHERE converted_to_order_id IS NOT NULL;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. ORDER ITEMS TABLE (PURCHASE-TIME IMMUTABLE SNAPSHOTS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    product_id UUID NULL REFERENCES public.products(id) ON DELETE SET NULL,
    price_snapshot_id UUID NULL REFERENCES public.product_price_snapshots(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    sku TEXT NULL,
    metal_type TEXT NULL,
    purity_code TEXT NULL,
    net_weight_grams NUMERIC(10, 3) NULL,
    gross_weight_grams NUMERIC(10, 3) NULL,
    selected_attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
    price_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
    unit_price NUMERIC(12, 2) NOT NULL,
    quantity INT NOT NULL DEFAULT 1,
    total_price NUMERIC(12, 2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_order_items_qty_pos CHECK (quantity >= 1),
    CONSTRAINT chk_order_items_prices_non_negative CHECK (unit_price >= 0 AND total_price >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON public.order_items(product_id) WHERE product_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. ORDER STATUS HISTORY (IMMUTABLE AUDIT TRAIL)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    from_status TEXT NULL,
    to_status TEXT NOT NULL,
    actor_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_role TEXT NOT NULL,
    reason TEXT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order ON public.order_status_history(order_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.trg_order_status_history_immutable()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Order status history is append-only and cannot be updated or deleted.';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_order_status_history_no_update ON public.order_status_history;
CREATE TRIGGER trg_order_status_history_no_update
    BEFORE UPDATE OR DELETE ON public.order_status_history
    FOR EACH ROW EXECUTE FUNCTION public.trg_order_status_history_immutable();

-- -----------------------------------------------------------------------------
-- 5. PAYMENTS & PAYMENT EVENTS (PROVIDER-AGNOSTIC ARCHITECTURE)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    payment_reference TEXT NOT NULL UNIQUE,
    amount NUMERIC(12, 2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    provider TEXT NOT NULL DEFAULT 'manual_in_store',
    provider_order_id TEXT NULL,
    provider_payment_id TEXT NULL,
    provider_signature TEXT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    idempotency_key TEXT NULL UNIQUE,
    failure_reason TEXT NULL,
    raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    captured_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_payments_amount_pos CHECK (amount >= 0),
    CONSTRAINT chk_payments_provider CHECK (
        provider IN ('mock_gateway', 'manual_in_store', 'razorpay_dev', 'upi_dev')
    ),
    CONSTRAINT chk_payments_status CHECK (
        status IN ('pending', 'authorized', 'captured', 'failed', 'refunded')
    )
);

CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_shop ON public.payments(shop_id);
CREATE INDEX IF NOT EXISTS idx_payments_customer ON public.payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_provider_ref ON public.payments(provider, provider_payment_id);

CREATE TABLE IF NOT EXISTS public.payment_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id UUID NULL REFERENCES public.payments(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL UNIQUE,
    provider TEXT NOT NULL,
    event_type TEXT NOT NULL,
    signature_verified BOOLEAN NOT NULL DEFAULT false,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_payment_events_payment ON public.payment_events(payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_events_event_id ON public.payment_events(event_id);

-- -----------------------------------------------------------------------------
-- 6. CANCELLATION REQUESTS, REFUNDS & DISPUTES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_cancellation_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    requested_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    requester_role TEXT NOT NULL,
    reason_category TEXT NOT NULL,
    reason_details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending_review',
    reviewed_by_admin_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    admin_notes TEXT NULL,
    reviewed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_ocr_requester_role CHECK (requester_role IN ('customer', 'seller')),
    CONSTRAINT chk_ocr_status CHECK (status IN ('pending_review', 'approved', 'rejected'))
);

CREATE INDEX IF NOT EXISTS idx_ocr_order ON public.order_cancellation_requests(order_id);
CREATE INDEX IF NOT EXISTS idx_ocr_shop ON public.order_cancellation_requests(shop_id);

CREATE TABLE IF NOT EXISTS public.order_refund_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
    payment_id UUID NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    requested_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    amount NUMERIC(12, 2) NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested',
    reviewed_by_admin_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    admin_notes TEXT NULL,
    reviewed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_orr_amount_pos CHECK (amount > 0),
    CONSTRAINT chk_orr_status CHECK (
        status IN ('requested', 'under_review', 'approved', 'rejected', 'processed_manual')
    )
);

CREATE INDEX IF NOT EXISTS idx_orr_order ON public.order_refund_requests(order_id);
CREATE INDEX IF NOT EXISTS idx_orr_shop ON public.order_refund_requests(shop_id);

CREATE TABLE IF NOT EXISTS public.order_disputes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    opened_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    initiator_role TEXT NOT NULL,
    dispute_category TEXT NOT NULL,
    claim_details TEXT NOT NULL,
    evidence_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'open',
    assigned_admin_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolution_notes TEXT NULL,
    resolved_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_od_initiator_role CHECK (initiator_role IN ('customer', 'seller')),
    CONSTRAINT chk_od_category CHECK (
        dispute_category IN ('product_condition', 'purity_mismatch', 'pricing_conflict', 'collection_issue', 'other')
    ),
    CONSTRAINT chk_od_status CHECK (status IN ('open', 'under_investigation', 'resolved', 'dismissed'))
);

CREATE INDEX IF NOT EXISTS idx_od_order ON public.order_disputes(order_id);
CREATE INDEX IF NOT EXISTS idx_od_shop ON public.order_disputes(shop_id);
CREATE INDEX IF NOT EXISTS idx_od_status ON public.order_disputes(status);

-- -----------------------------------------------------------------------------
-- 7. PLATFORM PERMISSIONS FOR MODULE 09
-- -----------------------------------------------------------------------------
INSERT INTO public.platform_permissions (code, description)
VALUES
    ('orders.read', 'Read-only access to view all platform customer orders and fulfilment records'),
    ('orders.manage', 'Administrative governance to oversee and manage orders and cancellations'),
    ('payments.read', 'Administrative inspection of payment transactions and webhook audit logs'),
    ('disputes.manage', 'Review and resolve order disputes and refund requests')
ON CONFLICT (code) DO NOTHING;

-- Grant to platform roles
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'super_admin', p.id FROM public.platform_permissions p
WHERE p.code IN ('orders.read', 'orders.manage', 'payments.read', 'disputes.manage')
ON CONFLICT (role_code, permission_id) DO NOTHING;

INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'finance_admin', p.id FROM public.platform_permissions p
WHERE p.code IN ('orders.read', 'payments.read', 'disputes.manage')
ON CONFLICT (role_code, permission_id) DO NOTHING;

INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'support_admin', p.id FROM public.platform_permissions p
WHERE p.code IN ('orders.read', 'disputes.manage')
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- Also add shop permission 'orders.update_status' if not present
INSERT INTO public.shop_permissions (code, description)
VALUES
    ('orders.manage', 'Manage showroom orders and fulfilment'),
    ('orders.update_status', 'Update order progress, collection readiness and completion')
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_cancellation_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_refund_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_disputes ENABLE ROW LEVEL SECURITY;

-- Orders policies
DROP POLICY IF EXISTS "orders_select_policy" ON public.orders;
CREATE POLICY "orders_select_policy" ON public.orders
    FOR SELECT TO authenticated
    USING (
        (customer_id = auth.uid() AND public.is_active_profile())
        OR public.is_shop_member(shop_id)
        OR public.has_platform_permission('orders.read')
        OR public.has_platform_permission('orders.manage')
        OR public.has_platform_permission('platform.admin')
    );

DROP POLICY IF EXISTS "orders_insert_policy" ON public.orders;
CREATE POLICY "orders_insert_policy" ON public.orders
    FOR INSERT TO authenticated
    WITH CHECK (
        customer_id = auth.uid() AND public.is_active_profile()
    );

DROP POLICY IF EXISTS "orders_update_policy" ON public.orders;
CREATE POLICY "orders_update_policy" ON public.orders
    FOR UPDATE TO authenticated
    USING (
        public.is_shop_member(shop_id)
        OR public.has_platform_permission('orders.manage')
        OR public.has_platform_permission('platform.admin')
    )
    WITH CHECK (
        public.is_shop_member(shop_id)
        OR public.has_platform_permission('orders.manage')
        OR public.has_platform_permission('platform.admin')
    );

-- Order items policies (inherit order visibility)
DROP POLICY IF EXISTS "order_items_select_policy" ON public.order_items;
CREATE POLICY "order_items_select_policy" ON public.order_items
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = order_items.order_id
              AND (
                (o.customer_id = auth.uid() AND public.is_active_profile())
                OR public.is_shop_member(o.shop_id)
                OR public.has_platform_permission('orders.read')
                OR public.has_platform_permission('orders.manage')
                OR public.has_platform_permission('platform.admin')
              )
        )
    );

-- Order status history policies
DROP POLICY IF EXISTS "order_status_history_select_policy" ON public.order_status_history;
CREATE POLICY "order_status_history_select_policy" ON public.order_status_history
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = order_status_history.order_id
              AND (
                (o.customer_id = auth.uid() AND public.is_active_profile())
                OR public.is_shop_member(o.shop_id)
                OR public.has_platform_permission('orders.read')
                OR public.has_platform_permission('orders.manage')
                OR public.has_platform_permission('platform.admin')
              )
        )
    );

-- Payments policies
DROP POLICY IF EXISTS "payments_select_policy" ON public.payments;
CREATE POLICY "payments_select_policy" ON public.payments
    FOR SELECT TO authenticated
    USING (
        (customer_id = auth.uid() AND public.is_active_profile())
        OR public.is_shop_member(shop_id)
        OR public.has_platform_permission('payments.read')
        OR public.has_platform_permission('orders.manage')
        OR public.has_platform_permission('platform.admin')
    );

-- Payment events policies (Admin only)
DROP POLICY IF EXISTS "payment_events_select_policy" ON public.payment_events;
CREATE POLICY "payment_events_select_policy" ON public.payment_events
    FOR SELECT TO authenticated
    USING (
        public.has_platform_permission('payments.read')
        OR public.has_platform_permission('platform.admin')
    );

-- Cancellation requests policies
DROP POLICY IF EXISTS "ocr_select_policy" ON public.order_cancellation_requests;
CREATE POLICY "ocr_select_policy" ON public.order_cancellation_requests
    FOR SELECT TO authenticated
    USING (
        (requested_by_user_id = auth.uid() AND public.is_active_profile())
        OR public.is_shop_member(shop_id)
        OR public.has_platform_permission('orders.manage')
        OR public.has_platform_permission('platform.admin')
    );

DROP POLICY IF EXISTS "ocr_insert_policy" ON public.order_cancellation_requests;
CREATE POLICY "ocr_insert_policy" ON public.order_cancellation_requests
    FOR INSERT TO authenticated
    WITH CHECK (
        requested_by_user_id = auth.uid() AND public.is_active_profile()
    );

-- Refund requests policies
DROP POLICY IF EXISTS "orr_select_policy" ON public.order_refund_requests;
CREATE POLICY "orr_select_policy" ON public.order_refund_requests
    FOR SELECT TO authenticated
    USING (
        (requested_by_user_id = auth.uid() AND public.is_active_profile())
        OR public.is_shop_member(shop_id)
        OR public.has_platform_permission('payments.read')
        OR public.has_platform_permission('disputes.manage')
        OR public.has_platform_permission('platform.admin')
    );

DROP POLICY IF EXISTS "orr_insert_policy" ON public.order_refund_requests;
CREATE POLICY "orr_insert_policy" ON public.order_refund_requests
    FOR INSERT TO authenticated
    WITH CHECK (
        requested_by_user_id = auth.uid() AND public.is_active_profile()
    );

-- Disputes policies
DROP POLICY IF EXISTS "od_select_policy" ON public.order_disputes;
CREATE POLICY "od_select_policy" ON public.order_disputes
    FOR SELECT TO authenticated
    USING (
        (opened_by_user_id = auth.uid() AND public.is_active_profile())
        OR public.is_shop_member(shop_id)
        OR public.has_platform_permission('disputes.manage')
        OR public.has_platform_permission('platform.admin')
    );

DROP POLICY IF EXISTS "od_insert_policy" ON public.order_disputes;
CREATE POLICY "od_insert_policy" ON public.order_disputes
    FOR INSERT TO authenticated
    WITH CHECK (
        opened_by_user_id = auth.uid() AND public.is_active_profile()
    );
