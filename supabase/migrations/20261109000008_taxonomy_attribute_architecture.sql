-- =============================================================================
-- Migration: 20261109000008_taxonomy_attribute_architecture.sql
-- Module: 05A — Product Taxonomy & Jewellery Attribute Architecture
-- Date: 2026-11-09
-- Description:
--   1. Extends `public.categories` additively to support multi-level jewellery
--      taxonomy (Category -> Subcategory -> Product Type), optional imagery,
--      scoped case-insensitive uniqueness, circular hierarchy prevention,
--      max-depth enforcement, and safe deletion blocking when in use.
--   2. Creates normalized relational attribute tables:
--      - `public.attribute_definitions`
--      - `public.attribute_options`
--      - `public.category_attributes`
--      - `public.product_attribute_values`
--   3. Enforces fail-closed Row-Level Security (FORCE RLS), revokes direct
--      client mutations from `authenticated`/`anon` so governance and tenant
--      mutations flow strictly through audited Server Actions, and prevents
--      public exposure of non-public or draft/inactive product attributes.
--   4. Preserves all existing seeded categories, products, pricing profiles,
--      and quotation snapshots untouched.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXTEND `public.categories` FOR EXTENSIBLE TAXONOMY HIERARCHY
-- -----------------------------------------------------------------------------
ALTER TABLE public.categories
    ADD COLUMN IF NOT EXISTS taxonomy_level TEXT NOT NULL DEFAULT 'category';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_categories_taxonomy_level'
          AND conrelid = 'public.categories'::regclass
    ) THEN
        ALTER TABLE public.categories
            ADD CONSTRAINT chk_categories_taxonomy_level
            CHECK (taxonomy_level IN ('category', 'subcategory', 'product_type'));
    END IF;
END $$;

ALTER TABLE public.categories
    ADD COLUMN IF NOT EXISTS image_url TEXT;

CREATE INDEX IF NOT EXISTS idx_categories_level_active
    ON public.categories(taxonomy_level, is_active, sort_order);

-- Prevent duplicate names (case-insensitive, trimmed) under the same parent scope.
CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_parent_lower_name
    ON public.categories (
        COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
        lower(btrim(name))
    );

-- Enforce hierarchy invariants: no self-parent, no cycles, valid parent->child level
-- sequence (category -> subcategory -> product_type), and no orphan depth shifts.
CREATE OR REPLACE FUNCTION public.enforce_category_hierarchy_invariants()
RETURNS TRIGGER AS $$
DECLARE
    v_parent_level TEXT;
    v_cursor UUID;
    v_steps INT := 0;
    v_has_children BOOLEAN := false;
BEGIN
    NEW.name := btrim(NEW.name);
    NEW.slug := lower(btrim(NEW.slug));

    IF char_length(NEW.name) < 2 THEN
        RAISE EXCEPTION 'Category name must be at least 2 characters.';
    END IF;

    IF NEW.slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' THEN
        RAISE EXCEPTION 'Category slug "%" must contain lowercase alphanumeric segments separated by hyphens.', NEW.slug;
    END IF;

    IF NEW.parent_id IS NULL THEN
        IF NEW.taxonomy_level <> 'category' THEN
            RAISE EXCEPTION 'Root taxonomy nodes without parent_id must have taxonomy_level = ''category''.';
        END IF;
    ELSE
        IF TG_OP = 'UPDATE' AND NEW.parent_id = NEW.id THEN
            RAISE EXCEPTION 'Category cannot be its own parent.';
        END IF;

        SELECT c.taxonomy_level
        INTO v_parent_level
        FROM public.categories c
        WHERE c.id = NEW.parent_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Parent category (%) does not exist.', NEW.parent_id;
        END IF;

        IF v_parent_level = 'category' AND NEW.taxonomy_level <> 'subcategory' THEN
            RAISE EXCEPTION 'Direct children of a root category must use taxonomy_level = ''subcategory''.';
        ELSIF v_parent_level = 'subcategory' AND NEW.taxonomy_level <> 'product_type' THEN
            RAISE EXCEPTION 'Direct children of a subcategory must use taxonomy_level = ''product_type''.';
        ELSIF v_parent_level = 'product_type' THEN
            RAISE EXCEPTION 'Product type nodes cannot have child categories (max 3 levels: category -> subcategory -> product_type).';
        END IF;

        -- Walk ancestors to reject any cycle (primarily on UPDATE)
        v_cursor := NEW.parent_id;
        WHILE v_cursor IS NOT NULL LOOP
            IF TG_OP = 'UPDATE' AND v_cursor = NEW.id THEN
                RAISE EXCEPTION 'Circular category parent relationship detected.';
            END IF;
            v_steps := v_steps + 1;
            IF v_steps > 5 THEN
                RAISE EXCEPTION 'Taxonomy hierarchy exceeds maximum depth.';
            END IF;
            SELECT parent_id INTO v_cursor
            FROM public.categories
            WHERE id = v_cursor;
        END LOOP;
    END IF;

    IF TG_OP = 'UPDATE' AND (OLD.taxonomy_level IS DISTINCT FROM NEW.taxonomy_level OR OLD.parent_id IS DISTINCT FROM NEW.parent_id) THEN
        SELECT EXISTS (
            SELECT 1 FROM public.categories c WHERE c.parent_id = OLD.id
        ) INTO v_has_children;

        IF v_has_children AND OLD.taxonomy_level IS DISTINCT FROM NEW.taxonomy_level THEN
            RAISE EXCEPTION 'Cannot change taxonomy_level on "%" while child nodes reference it.', OLD.name;
        END IF;
    END IF;

    NEW.updated_at := timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_categories_hierarchy_invariants ON public.categories;
CREATE TRIGGER trg_categories_hierarchy_invariants
    BEFORE INSERT OR UPDATE ON public.categories
    FOR EACH ROW EXECUTE FUNCTION public.enforce_category_hierarchy_invariants();

-- Block physical DELETE of categories in active/historical use so callers must deactivate (`is_active = false`).
CREATE OR REPLACE FUNCTION public.prevent_category_delete_when_in_use()
RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.categories c WHERE c.parent_id = OLD.id) THEN
        RAISE EXCEPTION 'Category "%" has child subcategories or product types and cannot be deleted. Deactivate it instead.', OLD.name;
    END IF;

    IF EXISTS (SELECT 1 FROM public.products p WHERE p.category_id = OLD.id) THEN
        RAISE EXCEPTION 'Category "%" is referenced by existing products and cannot be deleted. Deactivate it instead.', OLD.name;
    END IF;

    RETURN OLD;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_categories_prevent_delete_when_in_use ON public.categories;
CREATE TRIGGER trg_categories_prevent_delete_when_in_use
    BEFORE DELETE ON public.categories
    FOR EACH ROW EXECUTE FUNCTION public.prevent_category_delete_when_in_use();

-- Harden `public.categories` write surface: mutations flow strictly through admin Server Actions.
ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.categories FROM authenticated, anon;
GRANT SELECT ON public.categories TO authenticated, anon;

-- -----------------------------------------------------------------------------
-- 2. NORMALIZED ATTRIBUTE DEFINITIONS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attribute_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE
        CHECK (
            char_length(btrim(code)) >= 2
            AND char_length(code) <= 80
            AND code ~ '^[a-z][a-z0-9_]*$'
        ),
    label TEXT NOT NULL
        CHECK (char_length(btrim(label)) >= 1 AND char_length(label) <= 120),
    description TEXT,
    attribute_group TEXT NOT NULL
        CHECK (attribute_group IN ('material_metal', 'stones', 'physical', 'characteristics')),
    data_type TEXT NOT NULL
        CHECK (data_type IN ('text', 'number', 'boolean', 'single_select', 'multi_select', 'measurement', 'date')),
    unit_options JSONB NOT NULL DEFAULT '[]'::jsonb,
    default_unit TEXT,
    validation_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
    pricing_overlap_key TEXT
        CHECK (
            pricing_overlap_key IS NULL
            OR pricing_overlap_key IN ('metal_type', 'purity_code', 'metal_finish', 'net_metal_weight', 'gross_weight')
        ),
    is_filterable BOOLEAN NOT NULL DEFAULT true,
    is_public BOOLEAN NOT NULL DEFAULT true,
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_attr_defs_group_active
    ON public.attribute_definitions(attribute_group, is_active, sort_order);

ALTER TABLE public.attribute_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attribute_definitions FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.attribute_definitions FROM authenticated, anon;
GRANT SELECT ON public.attribute_definitions TO authenticated, anon;

DROP POLICY IF EXISTS "attribute_definitions_select" ON public.attribute_definitions;
CREATE POLICY "attribute_definitions_select" ON public.attribute_definitions
    FOR SELECT TO authenticated, anon
    USING (
        (is_active = true AND (is_public = true OR auth.uid() IS NOT NULL))
        OR public.has_platform_permission('catalogue.manage')
    );

-- -----------------------------------------------------------------------------
-- 3. ALLOWED OPTION VALUES FOR SINGLE_SELECT & MULTI_SELECT ATTRIBUTES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attribute_options (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attribute_id UUID NOT NULL REFERENCES public.attribute_definitions(id) ON DELETE CASCADE,
    value TEXT NOT NULL
        CHECK (char_length(btrim(value)) >= 1 AND char_length(value) <= 120),
    label TEXT NOT NULL
        CHECK (char_length(btrim(label)) >= 1 AND char_length(label) <= 120),
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_attribute_options_attr_value UNIQUE (attribute_id, value)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_attribute_options_attr_lower_label
    ON public.attribute_options(attribute_id, lower(btrim(label)));

CREATE INDEX IF NOT EXISTS idx_attribute_options_attr_active
    ON public.attribute_options(attribute_id, is_active, sort_order);

ALTER TABLE public.attribute_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attribute_options FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.attribute_options FROM authenticated, anon;
GRANT SELECT ON public.attribute_options TO authenticated, anon;

DROP POLICY IF EXISTS "attribute_options_select" ON public.attribute_options;
CREATE POLICY "attribute_options_select" ON public.attribute_options
    FOR SELECT TO authenticated, anon
    USING (
        (
            is_active = true
            AND EXISTS (
                SELECT 1 FROM public.attribute_definitions ad
                WHERE ad.id = attribute_options.attribute_id
                  AND ad.is_active = true
                  AND (ad.is_public = true OR auth.uid() IS NOT NULL)
            )
        )
        OR public.has_platform_permission('catalogue.manage')
    );

-- -----------------------------------------------------------------------------
-- 4. CATEGORY-TO-ATTRIBUTE BINDINGS (WITH CONTROLLED HIERARCHY INHERITANCE)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.category_attributes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
    attribute_id UUID NOT NULL REFERENCES public.attribute_definitions(id) ON DELETE CASCADE,
    is_required BOOLEAN NOT NULL DEFAULT false,
    inherit_to_children BOOLEAN NOT NULL DEFAULT true,
    display_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_category_attributes_pair UNIQUE (category_id, attribute_id)
);

CREATE INDEX IF NOT EXISTS idx_category_attributes_category
    ON public.category_attributes(category_id, is_active, display_order);

ALTER TABLE public.category_attributes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.category_attributes FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.category_attributes FROM authenticated, anon;
GRANT SELECT ON public.category_attributes TO authenticated, anon;

DROP POLICY IF EXISTS "category_attributes_select" ON public.category_attributes;
CREATE POLICY "category_attributes_select" ON public.category_attributes
    FOR SELECT TO authenticated, anon
    USING (
        is_active = true
        OR public.has_platform_permission('catalogue.manage')
    );

-- -----------------------------------------------------------------------------
-- 5. PRODUCT ATTRIBUTE VALUES (TYPED NORMALIZED RELATIONAL STORAGE)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_attribute_values (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    attribute_id UUID NOT NULL REFERENCES public.attribute_definitions(id) ON DELETE RESTRICT,
    value_text TEXT,
    value_number NUMERIC(14, 4),
    value_boolean BOOLEAN,
    value_json JSONB,
    value_unit TEXT,
    value_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_product_attribute_value_pair UNIQUE (product_id, attribute_id),
    CONSTRAINT chk_product_attr_has_value CHECK (
        value_text IS NOT NULL
        OR value_number IS NOT NULL
        OR value_boolean IS NOT NULL
        OR value_json IS NOT NULL
        OR value_date IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS idx_pav_product_id ON public.product_attribute_values(product_id);
CREATE INDEX IF NOT EXISTS idx_pav_attr_text ON public.product_attribute_values(attribute_id, lower(value_text)) WHERE value_text IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pav_attr_number ON public.product_attribute_values(attribute_id, value_number) WHERE value_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pav_attr_boolean ON public.product_attribute_values(attribute_id, value_boolean) WHERE value_boolean IS NOT NULL;

ALTER TABLE public.product_attribute_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_attribute_values FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.product_attribute_values FROM authenticated, anon;
GRANT SELECT ON public.product_attribute_values TO authenticated, anon;

-- Strict visibility isolation via SECURITY DEFINER helpers (required because direct SELECT on `public.products`
-- is revoked from `anon` and RLS-restricted for non-members):
-- public/anon users ONLY see public attributes of active products in active showrooms.
-- Draft/archived products or non-public attributes never leak across tenants or unauthenticated requests.
CREATE OR REPLACE FUNCTION public.is_public_active_product_attribute(
    p_product_id UUID,
    p_attribute_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.products p
        JOIN public.shops s ON s.id = p.shop_id
        JOIN public.attribute_definitions ad ON ad.id = p_attribute_id
        WHERE p.id = p_product_id
          AND p.status = 'active'
          AND s.selling_status = 'active'
          AND ad.is_public = true
    );
$$;

REVOKE ALL ON FUNCTION public.is_public_active_product_attribute(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_public_active_product_attribute(UUID, UUID) TO authenticated, anon;

CREATE OR REPLACE FUNCTION public.can_read_product_attributes(
    p_product_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.products p
        WHERE p.id = p_product_id
          AND (
              public.is_shop_member(p.shop_id)
              OR public.has_platform_permission('catalogue.manage')
          )
    );
$$;

REVOKE ALL ON FUNCTION public.can_read_product_attributes(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_product_attributes(UUID) TO authenticated;

DROP POLICY IF EXISTS "pav_select_public_active" ON public.product_attribute_values;
CREATE POLICY "pav_select_public_active" ON public.product_attribute_values
    FOR SELECT TO authenticated, anon
    USING (public.is_public_active_product_attribute(product_id, attribute_id));

DROP POLICY IF EXISTS "pav_select_shop_member_or_admin" ON public.product_attribute_values;
CREATE POLICY "pav_select_shop_member_or_admin" ON public.product_attribute_values
    FOR SELECT TO authenticated
    USING (public.can_read_product_attributes(product_id));

-- Shared updated_at touch trigger for normalized attribute tables
CREATE OR REPLACE FUNCTION public.touch_taxonomy_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_attr_defs_updated_at ON public.attribute_definitions;
CREATE TRIGGER trg_attr_defs_updated_at
    BEFORE UPDATE ON public.attribute_definitions
    FOR EACH ROW EXECUTE FUNCTION public.touch_taxonomy_updated_at();

DROP TRIGGER IF EXISTS trg_attr_options_updated_at ON public.attribute_options;
CREATE TRIGGER trg_attr_options_updated_at
    BEFORE UPDATE ON public.attribute_options
    FOR EACH ROW EXECUTE FUNCTION public.touch_taxonomy_updated_at();

DROP TRIGGER IF EXISTS trg_category_attributes_updated_at ON public.category_attributes;
CREATE TRIGGER trg_category_attributes_updated_at
    BEFORE UPDATE ON public.category_attributes
    FOR EACH ROW EXECUTE FUNCTION public.touch_taxonomy_updated_at();

DROP TRIGGER IF EXISTS trg_pav_updated_at ON public.product_attribute_values;
CREATE TRIGGER trg_pav_updated_at
    BEFORE UPDATE ON public.product_attribute_values
    FOR EACH ROW EXECUTE FUNCTION public.touch_taxonomy_updated_at();
