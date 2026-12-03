-- =============================================================================
-- AURIVON — MODULE 10: NOTIFICATIONS, EMAIL & COMMUNICATION ARCHITECTURE
-- Migration: 20261114000001_notifications_communication_architecture.sql
--
-- Capabilities:
-- 1. Extends `notification_preferences` with order, payment, inventory,
--    moderation, and mandatory security category toggles.
-- 2. Creates `notification_outbox` for persistent, reliable, idempotent email
--    and multi-channel dispatch with bounded exponential retry backoff.
-- 3. Creates `admin_broadcasts` for controlled, audited platform announcements.
-- 4. Enforces PostgreSQL Row-Level Security (RLS) and strict privilege boundaries.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. EXTEND NOTIFICATION PREFERENCES
-- -----------------------------------------------------------------------------
ALTER TABLE public.notification_preferences
    ADD COLUMN IF NOT EXISTS order_updates BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS payment_updates BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS inventory_alerts BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS moderation_alerts BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS security_alerts BOOLEAN NOT NULL DEFAULT true;

-- -----------------------------------------------------------------------------
-- 2. NOTIFICATION OUTBOX & DELIVERY TRACKING
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_id UUID REFERENCES public.notifications(id) ON DELETE SET NULL,
    recipient_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    recipient_name TEXT,
    event_type TEXT NOT NULL,
    category TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_html TEXT NOT NULL,
    body_text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    provider TEXT NOT NULL DEFAULT 'mock_adapter',
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    next_retry_at TIMESTAMPTZ,
    last_attempt_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    last_error TEXT,
    idempotency_key TEXT NOT NULL UNIQUE,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_outbox_status CHECK (
        status IN ('pending', 'sending', 'delivered', 'failed', 'skipped_preference', 'dead_letter')
    )
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending_retry
    ON public.notification_outbox (status, next_retry_at)
    WHERE status IN ('pending', 'failed');

CREATE INDEX IF NOT EXISTS idx_outbox_recipient
    ON public.notification_outbox (recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_outbox_event_type
    ON public.notification_outbox (event_type, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. ADMIN BROADCAST AUDIT LEDGER
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_broadcasts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    initiator_admin_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    target_audience TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    target_path TEXT,
    total_recipients INT NOT NULL DEFAULT 0,
    delivered_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_broadcast_audience CHECK (
        target_audience IN ('all_users', 'customers_only', 'sellers_only')
    )
);

CREATE INDEX IF NOT EXISTS idx_admin_broadcasts_created
    ON public.admin_broadcasts (created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. ROW-LEVEL SECURITY & PERMISSION BOUNDARIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox FORCE ROW LEVEL SECURITY;

ALTER TABLE public.admin_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_broadcasts FORCE ROW LEVEL SECURITY;

-- Revoke all permissions from anon / public
REVOKE ALL ON public.notification_outbox FROM anon, public;
REVOKE ALL ON public.admin_broadcasts FROM anon, public;

-- Grant selective privileges to authenticated role
GRANT SELECT ON public.notification_outbox TO authenticated;
GRANT SELECT, INSERT ON public.admin_broadcasts TO authenticated;

-- Policies for notification_preferences (Allow users to update own preferences)
DROP POLICY IF EXISTS "notification_preferences_self_update" ON public.notification_preferences;
CREATE POLICY "notification_preferences_self_update" ON public.notification_preferences
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "notification_preferences_self_insert" ON public.notification_preferences;
CREATE POLICY "notification_preferences_self_insert" ON public.notification_preferences
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());

-- Policies for notification_outbox:
-- Non-admin users cannot read outbox directly. Platform admins can inspect.
DROP POLICY IF EXISTS "notification_outbox_admin_read" ON public.notification_outbox;
CREATE POLICY "notification_outbox_admin_read" ON public.notification_outbox
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.platform_role_assignments pra
            WHERE pra.user_id = auth.uid()
        )
    );

-- Policies for admin_broadcasts:
-- Platform admins can read and insert broadcast records.
DROP POLICY IF EXISTS "admin_broadcasts_admin_read" ON public.admin_broadcasts;
CREATE POLICY "admin_broadcasts_admin_read" ON public.admin_broadcasts
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.platform_role_assignments pra
            WHERE pra.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "admin_broadcasts_admin_insert" ON public.admin_broadcasts;
CREATE POLICY "admin_broadcasts_admin_insert" ON public.admin_broadcasts
    FOR INSERT TO authenticated
    WITH CHECK (
        initiator_admin_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.platform_role_assignments pra
            WHERE pra.user_id = auth.uid()
        )
    );

