-- =============================================================================
-- AURIVON — MODULE 15: FASHION-FIRST MULTI-VENDOR MARKETPLACE EVOLUTION
-- Migration: 20261208000001_module15_fashion_first_evolution.sql
-- Purpose:
--   1. Additive fashion-first product taxonomy/material/purchase-mode/compare-at
--      price & same-day fulfilment columns (100% preserving gold & quotation flows).
--   2. Additive `product_variants` table with RLS + FORCE ROW LEVEL SECURITY for
--      optional SKU/size/colour/plating variants.
--   3. Additive `product_inventory` variant_id, `quantity_sold`, `last_restocked_at`,
--      plus `orders.reserved_until` & `delivery_speed` for atomic ready-stock control.
--   4. Hyperlocal Nagpur delivery zones (`delivery_zones`) & `shop_delivery_settings`
--      same-day cutoff, distance, prep time, and suspension configuration.
--   5. Featured product/shop merchandising flags and idempotent fashion-first
--      categories & style/occasion attribute seeding.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXTEND `public.shops` WITH FEATURED MERCHANDISING CONTROLS
-- -----------------------------------------------------------------------------
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS featured_rank INT NULL;

CREATE INDEX IF NOT EXISTS idx_shops_featured ON public.shops(is_featured, featured_rank) WHERE is_featured = true;

-- -----------------------------------------------------------------------------
-- 2. EXTEND `public.products` ADDITIVELY FOR FASHION-FIRST & INDEPENDENT PURCHASE MODES
-- -----------------------------------------------------------------------------
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS material_type TEXT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS purchase_mode TEXT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS compare_at_price NUMERIC(12, 2) NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS fixed_price_inr NUMERIC(12, 2) NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS same_day_eligible BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS prep_time_minutes INT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS customisable BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS featured_rank INT NULL;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS style_tags JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS occasion_tags JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS chk_products_purchase_mode;
ALTER TABLE public.products ADD CONSTRAINT chk_products_purchase_mode CHECK (
    purchase_mode IS NULL OR purchase_mode IN ('direct_buy', 'quote_only', 'both')
);

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS chk_products_compare_at_price;
ALTER TABLE public.products ADD CONSTRAINT chk_products_compare_at_price CHECK (
    compare_at_price IS NULL OR compare_at_price > 0
);

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS chk_products_fixed_price_inr;
ALTER TABLE public.products ADD CONSTRAINT chk_products_fixed_price_inr CHECK (
    fixed_price_inr IS NULL OR fixed_price_inr > 0
);

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS chk_products_prep_time_minutes;
ALTER TABLE public.products ADD CONSTRAINT chk_products_prep_time_minutes CHECK (
    prep_time_minutes IS NULL OR (prep_time_minutes >= 0 AND prep_time_minutes <= 10080)
);

CREATE INDEX IF NOT EXISTS idx_products_material_type ON public.products(material_type) WHERE material_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_purchase_mode ON public.products(purchase_mode) WHERE purchase_mode IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_same_day ON public.products(same_day_eligible) WHERE same_day_eligible = true;
CREATE INDEX IF NOT EXISTS idx_products_featured ON public.products(is_featured, featured_rank) WHERE is_featured = true;

-- Safe non-destructive backfill of promoted metadata columns where missing
UPDATE public.products
SET
    purchase_mode = COALESCE(
        purchase_mode,
        CASE
            WHEN LOWER(COALESCE(metadata->>'purchaseMode', '')) IN ('direct_buy', 'direct_purchase', 'direct', 'buy_now') THEN 'direct_buy'
            WHEN LOWER(COALESCE(metadata->>'purchaseMode', '')) IN ('quote_only', 'quotation_required', 'quotation', 'quote') THEN 'quote_only'
            WHEN LOWER(COALESCE(metadata->>'purchaseMode', '')) IN ('both', 'hybrid', 'direct_and_quote') THEN 'both'
            ELSE NULL
        END
    ),
    customisable = COALESCE(
        customisable,
        CASE
            WHEN LOWER(COALESCE(metadata->>'customisationAvailable', 'false')) = 'true' THEN true
            ELSE false
        END
    )
WHERE purchase_mode IS NULL AND metadata ? 'purchaseMode';

-- -----------------------------------------------------------------------------
-- 3. PRODUCT VARIANTS (SIZE / COLOUR / FINISH / PLATING / SKU / VARIANT PRICE)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_variants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    sku TEXT NULL,
    title TEXT NOT NULL,
    option_name TEXT NULL,
    option_value TEXT NOT NULL,
    price_inr NUMERIC(12, 2) NULL,
    compare_at_price NUMERIC(12, 2) NULL,
    gross_weight NUMERIC(10, 3) NULL,
    is_default BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INT NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_product_variants_price CHECK (price_inr IS NULL OR price_inr > 0),
    CONSTRAINT chk_product_variants_compare_at CHECK (compare_at_price IS NULL OR compare_at_price > 0)
);

CREATE INDEX IF NOT EXISTS idx_product_variants_product ON public.product_variants(product_id, is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_product_variants_shop ON public.product_variants(shop_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_variants_shop_sku
    ON public.product_variants(shop_id, UPPER(BTRIM(sku)))
    WHERE sku IS NOT NULL AND BTRIM(sku) <> '';

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_variants FROM anon;
GRANT SELECT ON public.product_variants TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.product_variants TO authenticated;

DROP POLICY IF EXISTS product_variants_public_read ON public.product_variants;
CREATE POLICY product_variants_public_read ON public.product_variants
    FOR SELECT TO anon, authenticated
    USING (
        is_active = true
        AND EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.shops s ON s.id = p.shop_id
            WHERE p.id = product_variants.product_id
              AND p.status = 'active'
              AND s.selling_status = 'active'
              AND s.verification_status = 'verified'
        )
    );

DROP POLICY IF EXISTS product_variants_member_write ON public.product_variants;
CREATE POLICY product_variants_member_write ON public.product_variants
    FOR ALL TO authenticated
    USING (public.is_shop_member(shop_id) OR public.has_platform_permission('catalogue.manage'))
    WITH CHECK (public.is_shop_member(shop_id) OR public.has_platform_permission('catalogue.manage'));

-- -----------------------------------------------------------------------------
-- 4. EXTEND `public.product_inventory` & `public.orders` FOR ATOMIC STOCK & EXPIRY
-- -----------------------------------------------------------------------------
ALTER TABLE public.product_inventory ADD COLUMN IF NOT EXISTS variant_id UUID NULL REFERENCES public.product_variants(id) ON DELETE CASCADE;
ALTER TABLE public.product_inventory ADD COLUMN IF NOT EXISTS quantity_sold INT NOT NULL DEFAULT 0;
ALTER TABLE public.product_inventory ADD COLUMN IF NOT EXISTS last_restocked_at TIMESTAMPTZ NULL;

ALTER TABLE public.product_inventory DROP CONSTRAINT IF EXISTS chk_product_inventory_sold_nonneg;
ALTER TABLE public.product_inventory ADD CONSTRAINT chk_product_inventory_sold_nonneg CHECK (quantity_sold >= 0);

CREATE INDEX IF NOT EXISTS idx_product_inventory_variant ON public.product_inventory(variant_id) WHERE variant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_product_inventory_low_stock ON public.product_inventory(shop_id, quantity_available);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS reserved_until TIMESTAMPTZ NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_speed TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS inventory_committed_at TIMESTAMPTZ NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS inventory_released_at TIMESTAMPTZ NULL;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_delivery_speed;
ALTER TABLE public.orders ADD CONSTRAINT chk_orders_delivery_speed CHECK (
    delivery_speed IN ('same_day', 'standard', 'collection')
);

-- -----------------------------------------------------------------------------
-- 5. HYPERLOCAL SAME-DAY & NAGPUR ZONE CONFIGURATION
-- -----------------------------------------------------------------------------
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT 'Nagpur';
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS origin_pincode TEXT NULL;
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS same_day_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS same_day_cutoff_time TEXT NULL DEFAULT '16:00';
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS same_day_fee NUMERIC(12, 2) NULL;
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS same_day_free_threshold NUMERIC(12, 2) NULL;
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS same_day_prep_minutes INT NOT NULL DEFAULT 90;
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS max_delivery_distance_km NUMERIC(6, 2) NULL;
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS same_day_pincodes JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS delivery_suspended BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.shop_delivery_settings ADD COLUMN IF NOT EXISTS suspension_reason TEXT NULL;

ALTER TABLE public.shop_delivery_settings DROP CONSTRAINT IF EXISTS chk_sds_same_day_fee;
ALTER TABLE public.shop_delivery_settings ADD CONSTRAINT chk_sds_same_day_fee CHECK (
    same_day_fee IS NULL OR same_day_fee >= 0
);

ALTER TABLE public.shop_delivery_settings DROP CONSTRAINT IF EXISTS chk_sds_prep_minutes;
ALTER TABLE public.shop_delivery_settings ADD CONSTRAINT chk_sds_prep_minutes CHECK (
    same_day_prep_minutes >= 0 AND same_day_prep_minutes <= 1440
);

CREATE TABLE IF NOT EXISTS public.delivery_zones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    city TEXT NOT NULL DEFAULT 'Nagpur',
    zone_name TEXT NOT NULL,
    zone_code TEXT NOT NULL UNIQUE,
    pincodes JSONB NOT NULL DEFAULT '[]'::jsonb,
    same_day_supported BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    max_radius_km NUMERIC(6, 2) NULL,
    notes TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_delivery_zones_city_active ON public.delivery_zones(city, is_active);

ALTER TABLE public.delivery_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_zones FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.delivery_zones FROM anon;
GRANT SELECT ON public.delivery_zones TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.delivery_zones TO authenticated;

DROP POLICY IF EXISTS delivery_zones_public_read ON public.delivery_zones;
CREATE POLICY delivery_zones_public_read ON public.delivery_zones
    FOR SELECT TO anon, authenticated
    USING (is_active = true OR public.has_platform_permission('platform.admin') OR public.has_platform_permission('orders.manage'));

DROP POLICY IF EXISTS delivery_zones_admin_write ON public.delivery_zones;
CREATE POLICY delivery_zones_admin_write ON public.delivery_zones
    FOR ALL TO authenticated
    USING (public.has_platform_permission('platform.admin') OR public.has_platform_permission('orders.manage'))
    WITH CHECK (public.has_platform_permission('platform.admin') OR public.has_platform_permission('orders.manage'));

-- Configurable Nagpur service zones (disabled for same-day by default until admin + delivery partner confirm live launch coverage)
INSERT INTO public.delivery_zones (city, zone_name, zone_code, pincodes, same_day_supported, is_active, max_radius_km, notes)
VALUES
    ('Nagpur', 'Central Nagpur (Sitabuldi, Mahal, Itwari, Civil Lines)', 'NGP-CENTRAL', '["440001","440002","440012","440018","440032"]'::jsonb, false, true, 8.0, 'Configure third-party hyperlocal partner before enabling live same-day coverage.'),
    ('Nagpur', 'West Nagpur (Dharampeth, Shankar Nagar, Bajaj Nagar)', 'NGP-WEST', '["440010","440011","440022","440033"]'::jsonb, false, true, 10.0, 'Configure third-party hyperlocal partner before enabling live same-day coverage.'),
    ('Nagpur', 'South Nagpur (Ramdaspeth, Dhantoli, Pratap Nagar, Wardha Rd)', 'NGP-SOUTH', '["440015","440020","440024","440025","440027"]'::jsonb, false, true, 12.0, 'Configure third-party hyperlocal partner before enabling live same-day coverage.'),
    ('Nagpur', 'East & North Nagpur (Lakadganj, Wardhaman Nagar, Jaripatka)', 'NGP-EAST-NORTH', '["440008","440009","440014","440017","440035"]'::jsonb, false, true, 14.0, 'Configure third-party hyperlocal partner before enabling live same-day coverage.')
ON CONFLICT (zone_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 6. IDEMPOTENT FASHION-FIRST CATEGORY & ATTRIBUTE EXTENSIONS
-- -----------------------------------------------------------------------------
INSERT INTO public.categories (name, slug, description, taxonomy_level, sort_order, is_active)
VALUES
    ('Oxidised Jewellery', 'oxidised-jewellery', 'Statement oxidised silver-tone jhumkas, chokers, and ethnic sets.', 'category', 85, true),
    ('Minimal / Daily Wear', 'minimal-daily-wear', 'Lightweight everyday studs, dainty pendants, and office-ready pieces.', 'category', 95, true),
    ('Hair Accessories', 'hair-accessories', 'Maang tikka, passas, hair pins, and floral or pearl hair ornaments.', 'category', 125, true),
    ('Other Accessories', 'other-accessories', 'Brooches, waist belts, payals, and fashion jewellery gift accessories.', 'category', 130, true),
    ('Gold Jewellery', 'gold-jewellery', 'Secondary fine gold collection with dynamic bullion-linked pricing & showroom quotes.', 'category', 140, true)
ON CONFLICT (slug) DO NOTHING;

-- Ensure core fashion attributes include Office Wear, Party Wear, Ethnic, Minimal, Oxidised without duplicating existing rows
INSERT INTO public.attribute_options (attribute_id, value, label, sort_order, is_active)
SELECT ad.id, v.val, v.lbl, v.srt, true
FROM public.attribute_definitions ad
JOIN (
    VALUES
        ('occasion', 'everyday', 'Everyday', 5),
        ('occasion', 'office_wear', 'Office Wear', 15),
        ('occasion', 'party_wear', 'Party Wear', 25),
        ('occasion', 'festive', 'Festive', 35),
        ('occasion', 'wedding', 'Wedding', 45),
        ('occasion', 'gifting', 'Gifting', 55),
        ('design_style', 'traditional', 'Traditional', 5),
        ('design_style', 'modern', 'Modern', 15),
        ('design_style', 'minimal', 'Minimal', 25),
        ('design_style', 'ethnic', 'Ethnic', 35),
        ('design_style', 'oxidised', 'Oxidised', 45),
        ('design_style', 'bridal', 'Bridal', 55),
        ('metal_type', 'artificial', 'Artificial', 5),
        ('metal_type', 'imitation', 'Imitation', 10),
        ('metal_type', 'oxidised', 'Oxidised', 15),
        ('metal_type', 'gold_plated', 'Gold-Plated', 20)
) AS v(attr_code, val, lbl, srt)
  ON ad.code = v.attr_code
WHERE NOT EXISTS (
    SELECT 1 FROM public.attribute_options ao
    WHERE ao.attribute_id = ad.id
      AND LOWER(BTRIM(ao.label)) = LOWER(BTRIM(v.lbl))
);
