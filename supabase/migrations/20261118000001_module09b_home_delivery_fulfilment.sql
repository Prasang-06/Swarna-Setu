-- =============================================================================
-- AURIVON — MODULE 09B: HOME DELIVERY & FULFILMENT EXTENSION
-- Migration: 20261118000001_module09b_home_delivery_fulfilment.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXTEND ORDER STATUS & FULFILMENT TYPE CONSTRAINTS
-- -----------------------------------------------------------------------------
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_status;
ALTER TABLE public.orders ADD CONSTRAINT chk_orders_status CHECK (
    status IN (
        'pending_payment',
        'payment_confirmed',
        'seller_accepted',
        'processing',
        'ready_for_collection',
        'ready_for_dispatch',
        'dispatched',
        'in_transit',
        'out_for_delivery',
        'delivery_attempt_failed',
        'delivered',
        'completed',
        'cancelled',
        'payment_failed',
        'return_initiated',
        'returned_to_origin'
    )
);

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_fulfilment_type;
ALTER TABLE public.orders ADD CONSTRAINT chk_orders_fulfilment_type CHECK (
    fulfilment_type IN ('in_store_collection', 'showroom_handover', 'home_delivery')
);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS shipping_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_amounts_non_negative;
ALTER TABLE public.orders ADD CONSTRAINT chk_orders_amounts_non_negative CHECK (
    subtotal_amount >= 0 AND tax_amount >= 0 AND discount_amount >= 0 AND total_amount >= 0 AND shipping_amount >= 0
);

-- -----------------------------------------------------------------------------
-- 2. EXTEND PRODUCT FULFILMENT ELIGIBILITY
-- -----------------------------------------------------------------------------
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS fulfilment_options TEXT NOT NULL DEFAULT 'collect_only';
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS delivery_lead_days INT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS max_delivery_radius_km INT NULL;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS chk_products_fulfilment_options;
ALTER TABLE public.products ADD CONSTRAINT chk_products_fulfilment_options CHECK (
    fulfilment_options IN ('collect_only', 'deliver_only', 'both')
);

-- -----------------------------------------------------------------------------
-- 3. EXTEND SHOP DELIVERY ENABLEMENT
-- -----------------------------------------------------------------------------
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS delivery_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS delivery_min_order_value NUMERIC(12, 2) NULL;
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS delivery_max_order_value NUMERIC(12, 2) NULL;

-- -----------------------------------------------------------------------------
-- 4. CUSTOMER ADDRESSES TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_addresses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    label TEXT NULL DEFAULT 'Home',
    recipient_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    alternate_phone TEXT NULL,
    address_line1 TEXT NOT NULL,
    address_line2 TEXT NULL,
    landmark TEXT NULL,
    city TEXT NOT NULL,
    district TEXT NULL,
    state TEXT NOT NULL,
    postal_code TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'IN',
    is_default BOOLEAN NOT NULL DEFAULT false,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer ON public.customer_addresses(customer_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_customer_addresses_default ON public.customer_addresses(customer_id) WHERE is_default = true AND is_archived = false;

-- -----------------------------------------------------------------------------
-- 5. ORDER DELIVERY DETAILS (IMMUTABLE SNAPSHOT)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_delivery_details (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
    customer_address_id UUID NULL REFERENCES public.customer_addresses(id) ON DELETE SET NULL,
    recipient_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    alternate_phone TEXT NULL,
    address_line1 TEXT NOT NULL,
    address_line2 TEXT NULL,
    landmark TEXT NULL,
    city TEXT NOT NULL,
    district TEXT NULL,
    state TEXT NOT NULL,
    postal_code TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'IN',
    shipping_charge NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    estimated_delivery_date TIMESTAMPTZ NULL,
    special_instructions TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT chk_order_delivery_shipping_charge CHECK (shipping_charge >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_delivery_details_order ON public.order_delivery_details(order_id);

-- -----------------------------------------------------------------------------
-- 6. SHOP DELIVERY SETTINGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_delivery_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL UNIQUE REFERENCES public.shops(id) ON DELETE CASCADE,
    is_enabled BOOLEAN NOT NULL DEFAULT false,
    rate_type TEXT NOT NULL DEFAULT 'unconfigured',
    base_charge NUMERIC(12, 2) NULL,
    free_shipping_threshold NUMERIC(12, 2) NULL,
    serviceable_pincodes JSONB NOT NULL DEFAULT '[]'::jsonb,
    allow_all_pincodes BOOLEAN NOT NULL DEFAULT false,
    handling_days INT NOT NULL DEFAULT 2,
    courier_partner TEXT NULL DEFAULT 'manual_dispatch',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_shop_delivery_rate_type CHECK (
        rate_type IN ('flat_rate', 'order_value_tiered', 'weight_tiered', 'free', 'pending_quotation', 'unconfigured')
    ),
    CONSTRAINT chk_shop_delivery_base_charge CHECK (base_charge IS NULL OR base_charge >= 0),
    CONSTRAINT chk_shop_delivery_free_thresh CHECK (free_shipping_threshold IS NULL OR free_shipping_threshold >= 0)
);

-- -----------------------------------------------------------------------------
-- 7. SHIPMENTS TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shipments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    shipment_number TEXT NOT NULL UNIQUE,
    courier_provider TEXT NOT NULL DEFAULT 'manual_dispatch',
    service_type TEXT NULL DEFAULT 'standard',
    awb_number TEXT NULL,
    tracking_url TEXT NULL,
    shipping_label_url TEXT NULL,
    status TEXT NOT NULL DEFAULT 'manifested',
    dispatch_date TIMESTAMPTZ NULL,
    estimated_delivery TIMESTAMPTZ NULL,
    delivered_at TIMESTAMPTZ NULL,
    delivery_passcode TEXT NULL,
    delivery_passcode_verified_at TIMESTAMPTZ NULL,
    recipient_signature TEXT NULL,
    weight_grams NUMERIC(10, 3) NULL,
    dimensions_cm JSONB NULL,
    failure_reason TEXT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_shipments_status CHECK (
        status IN (
            'manifested',
            'dispatched',
            'in_transit',
            'out_for_delivery',
            'delivery_attempt_failed',
            'delivered',
            'undeliverable',
            'return_initiated',
            'returned_to_origin'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_shipments_order ON public.shipments(order_id);
CREATE INDEX IF NOT EXISTS idx_shipments_shop ON public.shipments(shop_id);
CREATE INDEX IF NOT EXISTS idx_shipments_awb ON public.shipments(awb_number) WHERE awb_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_status ON public.shipments(status);

-- -----------------------------------------------------------------------------
-- 8. SHIPMENT EVENTS TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shipment_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shipment_id UUID NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
    event_code TEXT NOT NULL,
    event_status TEXT NOT NULL,
    location TEXT NULL,
    description TEXT NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    source TEXT NOT NULL DEFAULT 'seller_manual',
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT uq_shipment_events_dedup UNIQUE (shipment_id, event_code, occurred_at)
);

CREATE INDEX IF NOT EXISTS idx_shipment_events_shipment_time ON public.shipment_events(shipment_id, occurred_at DESC);

-- -----------------------------------------------------------------------------
-- 9. ENABLE ROW LEVEL SECURITY & HARDEN GRANTS
-- -----------------------------------------------------------------------------
ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_addresses FORCE ROW LEVEL SECURITY;

ALTER TABLE public.order_delivery_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_delivery_details FORCE ROW LEVEL SECURITY;

ALTER TABLE public.shop_delivery_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_delivery_settings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.shipment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_events FORCE ROW LEVEL SECURITY;

-- Revoke anon access
REVOKE ALL ON public.customer_addresses FROM anon;
REVOKE ALL ON public.order_delivery_details FROM anon;
REVOKE ALL ON public.shipments FROM anon;
REVOKE ALL ON public.shipment_events FROM anon;
GRANT SELECT ON public.shop_delivery_settings TO anon, authenticated;

-- Grants for authenticated
GRANT SELECT, INSERT, UPDATE ON public.customer_addresses TO authenticated;
GRANT SELECT ON public.order_delivery_details TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.shipments TO authenticated;
GRANT SELECT, INSERT ON public.shipment_events TO authenticated;
GRANT INSERT, UPDATE ON public.shop_delivery_settings TO authenticated;

-- RLS: customer_addresses
DROP POLICY IF EXISTS customer_addresses_owner ON public.customer_addresses;
CREATE POLICY customer_addresses_owner ON public.customer_addresses
    FOR ALL TO authenticated
    USING (customer_id = auth.uid() OR public.has_platform_permission('platform.admin'))
    WITH CHECK (customer_id = auth.uid() OR public.has_platform_permission('platform.admin'));

-- RLS: order_delivery_details
DROP POLICY IF EXISTS order_delivery_details_read ON public.order_delivery_details;
CREATE POLICY order_delivery_details_read ON public.order_delivery_details
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = order_delivery_details.order_id
            AND (
                (o.customer_id = auth.uid() AND public.is_active_profile()) OR
                public.is_shop_member(o.shop_id) OR
                public.has_platform_permission('orders.read') OR
                public.has_platform_permission('platform.admin')
            )
        )
    );

-- RLS: shop_delivery_settings
DROP POLICY IF EXISTS shop_delivery_settings_read ON public.shop_delivery_settings;
CREATE POLICY shop_delivery_settings_read ON public.shop_delivery_settings
    FOR SELECT TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS shop_delivery_settings_write ON public.shop_delivery_settings;
CREATE POLICY shop_delivery_settings_write ON public.shop_delivery_settings
    FOR ALL TO authenticated
    USING (public.is_shop_member(shop_id) OR public.has_platform_permission('platform.admin'))
    WITH CHECK (public.is_shop_member(shop_id) OR public.has_platform_permission('platform.admin'));

-- RLS: shipments
DROP POLICY IF EXISTS shipments_read ON public.shipments;
CREATE POLICY shipments_read ON public.shipments
    FOR SELECT TO authenticated
    USING (
        public.is_shop_member(shop_id) OR
        public.has_platform_permission('orders.read') OR
        public.has_platform_permission('platform.admin') OR
        EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = shipments.order_id
            AND o.customer_id = auth.uid()
            AND public.is_active_profile()
        )
    );

DROP POLICY IF EXISTS shipments_staff_write ON public.shipments;
CREATE POLICY shipments_staff_write ON public.shipments
    FOR ALL TO authenticated
    USING (
        public.is_shop_member(shop_id) OR
        public.has_platform_permission('orders.manage') OR
        public.has_platform_permission('platform.admin')
    )
    WITH CHECK (
        public.is_shop_member(shop_id) OR
        public.has_platform_permission('orders.manage') OR
        public.has_platform_permission('platform.admin')
    );

-- RLS: shipment_events
DROP POLICY IF EXISTS shipment_events_read ON public.shipment_events;
CREATE POLICY shipment_events_read ON public.shipment_events
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.shipments s
            WHERE s.id = shipment_events.shipment_id
            AND (
                public.is_shop_member(s.shop_id) OR
                public.has_platform_permission('orders.read') OR
                public.has_platform_permission('platform.admin') OR
                EXISTS (
                    SELECT 1 FROM public.orders o
                    WHERE o.id = s.order_id
                    AND o.customer_id = auth.uid()
                    AND public.is_active_profile()
                )
            )
        )
    );

DROP POLICY IF EXISTS shipment_events_staff_insert ON public.shipment_events;
CREATE POLICY shipment_events_staff_insert ON public.shipment_events
    FOR INSERT TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.shipments s
            WHERE s.id = shipment_events.shipment_id
            AND (
                public.is_shop_member(s.shop_id) OR
                public.has_platform_permission('orders.manage') OR
                public.has_platform_permission('platform.admin')
            )
        )
    );
