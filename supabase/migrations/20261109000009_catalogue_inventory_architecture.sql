-- =============================================================================
-- Migration: 20261109000009_catalogue_inventory_architecture.sql
-- Module: 05B — Product Catalogue Management & Inventory Architecture
-- Date: 2026-11-09
-- Description:
--   1. Seeds missing showroom permission (`catalogue.import`) and configurable
--      PlatformSetting `'catalogue.inventory_policy'` (keeping unresolved
--      Decisions 04/05 configurable rather than hardcoded).
--   2. Extends `public.products` additively for validated lifecycle states
--      (`draft`, `pending_review`, `rejected`, `active`, `inactive`, `archived`),
--      lifecycle timestamps (`published_at`, `inactive_at`, `archived_at`,
--      `submitted_for_review_at`, `rejected_at`, `status_reason`, `updated_by`),
--      explicit stock mode (`track_inventory`, `stock_mode`), extended availability
--      states, physical net<=gross check, and shop-scoped normalized SKU uniqueness
--      (`(shop_id, lower(btrim(sku))) WHERE sku IS NOT NULL`).
--   3. Adds composite unique keys `(shop_id, id)` on `public.products` and
--      `public.shop_branches` so inventory tables enforce strict same-shop
--      integrity at the PostgreSQL layer.
--   4. Creates `public.product_inventory` (current physical stock snapshot per
--      product or showroom branch counter, generated `quantity_available`, and
--      hard non-negative & `quantity_reserved <= quantity_on_hand` constraints)
--      plus `public.inventory_movements` (append-only immutable stock ledger
--      protected by BEFORE UPDATE/DELETE trigger).
--   5. Enforces fail-closed RLS (`FORCE ROW LEVEL SECURITY`, revokes all direct
--      client INSERT/UPDATE/DELETE and anon SELECT) while keeping public views
--      strictly scoped to `p.status = 'active' AND s.selling_status = 'active'`
--      with zero private stock counts or internal notes leaked.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PERMISSIONS & CONFIGURABLE INVENTORY/PUBLICATION POLICY
-- -----------------------------------------------------------------------------
INSERT INTO public.shop_permissions (code, description)
VALUES (
    'catalogue.import',
    'Validate and commit bulk CSV catalogue imports for authorized showroom'
)
ON CONFLICT (code) DO UPDATE
SET description = EXCLUDED.description;

INSERT INTO public.platform_settings (key, value, description, is_secret)
VALUES (
    'catalogue.inventory_policy',
    '{
      "lowStockThresholdDefault": 2,
      "requireModerationBeforePublish": false,
      "requireCategoryForPublish": false,
      "requireImageForPublish": false,
      "allowPublicDisplayWhenOutOfStock": true,
      "autoDeriveAvailabilityFromInventory": true,
      "policyStatus": "pending_decision_04_05"
    }'::jsonb,
    'Configurable product publication gates, stock thresholds, and availability derivation while Platform Decisions 04 and 05 remain open.',
    false
)
ON CONFLICT (key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. EXTEND `public.products` FOR LIFECYCLE, SKU INTEGRITY & STOCK MODES
-- -----------------------------------------------------------------------------
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS inactive_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS submitted_for_review_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS status_reason TEXT,
    ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS track_inventory BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS stock_mode TEXT NOT NULL DEFAULT 'standard';

-- Safe additive backfill without touching legacy pricing JSON or SKUs
UPDATE public.products
SET sku = NULL
WHERE sku IS NOT NULL AND btrim(sku) = '';

UPDATE public.products
SET sku = btrim(sku)
WHERE sku IS NOT NULL AND sku <> btrim(sku);

UPDATE public.products
SET published_at = COALESCE(published_at, updated_at)
WHERE status = 'active' AND published_at IS NULL;

UPDATE public.products
SET stock_mode = 'made_to_order',
    track_inventory = false
WHERE availability_status = 'made_to_order'
  AND stock_mode = 'standard';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_products_status'
          AND conrelid = 'public.products'::regclass
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT chk_products_status
            CHECK (status IN ('draft', 'pending_review', 'rejected', 'active', 'inactive', 'archived'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_products_availability_status'
          AND conrelid = 'public.products'::regclass
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT chk_products_availability_status
            CHECK (
                availability_status IN (
                    'available',
                    'unavailable',
                    'out_of_stock',
                    'reserved',
                    'made_to_order',
                    'in_stock',
                    'low_stock',
                    'custom_order',
                    'on_enquiry'
                )
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_products_stock_mode'
          AND conrelid = 'public.products'::regclass
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT chk_products_stock_mode
            CHECK (stock_mode IN ('standard', 'made_to_order', 'custom_order', 'on_enquiry', 'unquantified'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_products_sku_format'
          AND conrelid = 'public.products'::regclass
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT chk_products_sku_format
            CHECK (
                sku IS NULL OR (
                    char_length(sku) BETWEEN 2 AND 64
                    AND sku = btrim(sku)
                    AND sku ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{1,63}$'
                )
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_products_net_lte_gross'
          AND conrelid = 'public.products'::regclass
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT chk_products_net_lte_gross
            CHECK (gross_weight IS NULL OR net_weight IS NULL OR net_weight <= gross_weight);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_products_shop_id_id'
          AND conrelid = 'public.products'::regclass
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT uq_products_shop_id_id UNIQUE (shop_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_shop_branches_shop_id_id'
          AND conrelid = 'public.shop_branches'::regclass
    ) THEN
        ALTER TABLE public.shop_branches
            ADD CONSTRAINT uq_shop_branches_shop_id_id UNIQUE (shop_id, id);
    END IF;
END $$;

-- Shop-scoped case-insensitive and whitespace-trimmed SKU uniqueness
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_shop_normalized_sku
    ON public.products (shop_id, lower(btrim(sku)))
    WHERE sku IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_shop_status_updated
    ON public.products (shop_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_shop_availability
    ON public.products (shop_id, availability_status);

-- Keep safe public projection view strictly non-sensitive (add stock_mode at tail only)
CREATE OR REPLACE VIEW public.public_catalogue_items AS
SELECT
    p.id,
    p.shop_id,
    p.category_id,
    p.title,
    p.slug,
    p.description,
    p.sku,
    p.gross_weight,
    p.net_weight,
    p.status,
    p.availability_status,
    p.created_at,
    p.updated_at,
    p.stock_mode
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
WHERE p.status = 'active'
  AND s.selling_status = 'active';

GRANT SELECT ON public.public_catalogue_items TO authenticated, anon;

-- -----------------------------------------------------------------------------
-- 3. INVENTORY STOCK SNAPSHOTS (`public.product_inventory`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_inventory (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    branch_id UUID REFERENCES public.shop_branches(id) ON DELETE RESTRICT,
    quantity_on_hand INT NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
    quantity_reserved INT NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
    quantity_available INT GENERATED ALWAYS AS (quantity_on_hand - quantity_reserved) STORED,
    low_stock_threshold INT CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0),
    bin_location TEXT CHECK (bin_location IS NULL OR char_length(btrim(bin_location)) <= 120),
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT chk_product_inventory_reserved_lte_on_hand CHECK (quantity_reserved <= quantity_on_hand),
    CONSTRAINT fk_product_inventory_shop_product FOREIGN KEY (shop_id, product_id)
        REFERENCES public.products(shop_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_product_inventory_shop_branch FOREIGN KEY (shop_id, branch_id)
        REFERENCES public.shop_branches(shop_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_inventory_shop_wide
    ON public.product_inventory (product_id)
    WHERE branch_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_inventory_branch
    ON public.product_inventory (product_id, branch_id)
    WHERE branch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_product_inventory_shop_product
    ON public.product_inventory (shop_id, product_id);

CREATE INDEX IF NOT EXISTS idx_product_inventory_shop_branch
    ON public.product_inventory (shop_id, branch_id);

CREATE OR REPLACE FUNCTION public.touch_product_inventory_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_product_inventory_updated_at ON public.product_inventory;
CREATE TRIGGER trg_product_inventory_updated_at
    BEFORE UPDATE ON public.product_inventory
    FOR EACH ROW EXECUTE FUNCTION public.touch_product_inventory_updated_at();

ALTER TABLE public.product_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_inventory FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.product_inventory FROM authenticated, anon;
REVOKE SELECT ON public.product_inventory FROM anon;
GRANT SELECT ON public.product_inventory TO authenticated;

DROP POLICY IF EXISTS "product_inventory_shop_read" ON public.product_inventory;
CREATE POLICY "product_inventory_shop_read" ON public.product_inventory
    FOR SELECT TO authenticated
    USING (public.is_shop_member(shop_id));

-- -----------------------------------------------------------------------------
-- 4. APPEND-ONLY INVENTORY MOVEMENTS LEDGER (`public.inventory_movements`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    inventory_item_id UUID NOT NULL REFERENCES public.product_inventory(id) ON DELETE RESTRICT,
    branch_id UUID REFERENCES public.shop_branches(id) ON DELETE RESTRICT,
    movement_type TEXT NOT NULL
        CHECK (
            movement_type IN (
                'initial_seed',
                'restock',
                'manual_adjustment',
                'damage_loss',
                'branch_transfer_in',
                'branch_transfer_out',
                'reservation_hold',
                'reservation_release'
            )
        ),
    quantity_delta INT NOT NULL,
    reserved_delta INT NOT NULL DEFAULT 0,
    before_on_hand INT NOT NULL CHECK (before_on_hand >= 0),
    after_on_hand INT NOT NULL CHECK (after_on_hand >= 0),
    before_reserved INT NOT NULL CHECK (before_reserved >= 0),
    after_reserved INT NOT NULL CHECK (after_reserved >= 0),
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) >= 3 AND char_length(reason) <= 500),
    reference_code TEXT CHECK (reference_code IS NULL OR char_length(btrim(reference_code)) <= 120),
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT fk_inventory_movements_shop_product FOREIGN KEY (shop_id, product_id)
        REFERENCES public.products(shop_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_movements_shop_branch FOREIGN KEY (shop_id, branch_id)
        REFERENCES public.shop_branches(shop_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_shop_product_created
    ON public.inventory_movements (shop_id, product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_branch_created
    ON public.inventory_movements (shop_id, branch_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_inventory_movement_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'inventory_movements is an append-only ledger and cannot be %.', TG_OP;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_inventory_movements_immutable ON public.inventory_movements;
CREATE TRIGGER trg_inventory_movements_immutable
    BEFORE UPDATE OR DELETE ON public.inventory_movements
    FOR EACH ROW EXECUTE FUNCTION public.prevent_inventory_movement_mutation();

ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.inventory_movements FROM authenticated, anon;
REVOKE SELECT ON public.inventory_movements FROM anon;
GRANT SELECT ON public.inventory_movements TO authenticated;

DROP POLICY IF EXISTS "inventory_movements_shop_read" ON public.inventory_movements;
CREATE POLICY "inventory_movements_shop_read" ON public.inventory_movements
    FOR SELECT TO authenticated
    USING (public.is_shop_member(shop_id));

