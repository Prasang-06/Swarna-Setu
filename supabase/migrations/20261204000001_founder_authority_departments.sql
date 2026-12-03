-- ============================================================================
-- AURIVON — FOUNDER AUTHORITY, SIX-DEPARTMENT GOVERNANCE & OVERRIDE WORKFLOWS
-- Additive, idempotent migration:
--   1. Seed complete billing, analytics, payment reconciliation, founder override,
--      and 6-department (executive, finance, operations, marketing, strategy,
--      technology) granular permissions in `public.platform_permissions`.
--   2. Grant identical organization-wide authority to `founder_ceo` and
--      `founder_cto` (plus `super_admin`), while preserving separate functional
--      role codes (`founder_ceo` vs `founder_cto`).
--   3. Create `public.department_workflows` with strict RLS so both founders
--      can view department head reports across all six departments and exercise
--      audited Founder Override independently when any department head is offline.
-- ============================================================================

--------------------------------------------------------------------------------
-- 1. SEED GRANULAR FINANCE, ANALYTICS, DEPARTMENT & FOUNDER PERMISSIONS
--------------------------------------------------------------------------------

INSERT INTO public.platform_permissions (code, description) VALUES
  ('subscriptions.read', 'Read-only inspection of showroom subscription plans, invoices, and billing telemetry'),
  ('subscriptions.manage', 'Create, update, and administratively override showroom subscription statuses and renewals'),
  ('billing.manage', 'Review manual settlement proofs, verify invoices, and apply billing adjustments or fee waivers'),
  ('analytics.read', 'Access baseline marketplace analytics summaries'),
  ('analytics.platform.read', 'Access company-wide cross-tenant analytics across all departments'),
  ('analytics.financial.read', 'Access platform financial GOV, subscription revenue, and payment reconciliation analytics'),
  ('analytics.export', 'Export company-wide analytics and audit CSV reports'),
  ('payments.reconcile', 'Execute payment ledger and refund integrity reconciliation checks'),
  ('founder.override', 'Exercise Founder Override to take over any department workflow without requiring the department head online'),
  ('department.executive.read', 'Read Executive department dashboards, board KPIs, and cross-department reports'),
  ('department.executive.manage', 'Manage Executive department directives and founder-level governance decisions'),
  ('department.finance.read', 'Read Finance department ledger, settlements, refunds, and financial reports'),
  ('department.finance.manage', 'Manage Finance department operations including refunds, settlements, waivers, and reconciliation'),
  ('department.operations.read', 'Read Operations department queues, showroom verifications, fulfilment, and disputes'),
  ('department.operations.manage', 'Manage Operations department workflows, overrides, and marketplace fulfilment'),
  ('department.marketing.read', 'Read Marketing department conversion funnels, category demand, and campaign analytics'),
  ('department.marketing.manage', 'Manage Marketing department campaigns, featured broadcasts, and engagement initiatives'),
  ('department.strategy.read', 'Read Strategy department retention leaderboards, pricing policies, and growth metrics'),
  ('department.strategy.manage', 'Manage Strategy department pricing policies, subscription tiers, and expansion workflows'),
  ('department.technology.read', 'Read Technology department DB telemetry, outbox queues, RBAC security posture, and settings'),
  ('department.technology.manage', 'Manage Technology department platform settings, maintenance windows, and role governance')
ON CONFLICT (code) DO NOTHING;

--------------------------------------------------------------------------------
-- 2. GRANT ORGANIZATION-WIDE PERMISSIONS TO BOTH FOUNDER ROLES & SUPER_ADMIN
--------------------------------------------------------------------------------
-- Both `founder_ceo` (Arya Gurav) and `founder_cto` (Prasang Borkute) receive
-- identical organization-wide authority across all 6 departments, finance,
-- analytics, audit logs, platform settings, and Founder Override.

INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT r.role_code, p.id
FROM (VALUES ('founder_ceo'), ('founder_cto'), ('super_admin')) AS r(role_code)
CROSS JOIN public.platform_permissions p
ON CONFLICT (role_code, permission_id) DO NOTHING;

-- Department-scoped baseline mappings for specialized non-founder admins
INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'finance_admin', id FROM public.platform_permissions
WHERE code IN (
  'department.finance.read',
  'department.finance.manage',
  'billing.manage',
  'subscriptions.read',
  'analytics.read',
  'analytics.financial.read',
  'payments.reconcile'
)
ON CONFLICT (role_code, permission_id) DO NOTHING;

INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'ops_admin', id FROM public.platform_permissions
WHERE code IN (
  'department.operations.read',
  'department.operations.manage',
  'orders.read',
  'orders.manage',
  'analytics.read'
)
ON CONFLICT (role_code, permission_id) DO NOTHING;

INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'verification_admin', id FROM public.platform_permissions
WHERE code IN ('department.operations.read')
ON CONFLICT (role_code, permission_id) DO NOTHING;

INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'moderation_admin', id FROM public.platform_permissions
WHERE code IN ('department.operations.read')
ON CONFLICT (role_code, permission_id) DO NOTHING;

INSERT INTO public.platform_role_permissions (role_code, permission_id)
SELECT 'support_admin', id FROM public.platform_permissions
WHERE code IN ('department.operations.read', 'payments.read')
ON CONFLICT (role_code, permission_id) DO NOTHING;

--------------------------------------------------------------------------------
-- 3. DEPARTMENT WORKFLOWS & FOUNDER OVERRIDE STATE TABLE
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.department_workflows (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    department_code TEXT NOT NULL,
    title TEXT NOT NULL,
    workflow_type TEXT NOT NULL DEFAULT 'report',
    status TEXT NOT NULL DEFAULT 'open',
    priority TEXT NOT NULL DEFAULT 'normal',
    assigned_head_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    assigned_head_role TEXT NULL,
    head_available BOOLEAN NOT NULL DEFAULT true,
    active_owner_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    summary TEXT NOT NULL,
    report_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    taken_over_by_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    taken_over_by_role TEXT NULL,
    taken_over_functional_role TEXT NULL,
    taken_over_at TIMESTAMPTZ NULL,
    override_reason TEXT NULL,
    resolution_notes TEXT NULL,
    resolved_by_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ NULL,
    created_by_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT chk_dept_wf_department CHECK (
        department_code IN ('executive', 'finance', 'operations', 'marketing', 'strategy', 'technology')
    ),
    CONSTRAINT chk_dept_wf_type CHECK (
        workflow_type IN ('report', 'escalation', 'settlement_review', 'refund_escalation', 'operational_takeover', 'security_action', 'strategy_initiative')
    ),
    CONSTRAINT chk_dept_wf_status CHECK (
        status IN ('open', 'awaiting_head', 'taken_over', 'resolved', 'closed')
    ),
    CONSTRAINT chk_dept_wf_priority CHECK (
        priority IN ('low', 'normal', 'high', 'critical')
    ),
    CONSTRAINT chk_dept_wf_functional_role CHECK (
        taken_over_functional_role IS NULL OR taken_over_functional_role IN ('CEO', 'CTO')
    )
);

CREATE INDEX IF NOT EXISTS idx_dept_workflows_dept_status
    ON public.department_workflows (department_code, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dept_workflows_taken_over_by
    ON public.department_workflows (taken_over_by_id, taken_over_at DESC);

ALTER TABLE public.department_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_workflows FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "department_workflows_select_admin" ON public.department_workflows;
CREATE POLICY "department_workflows_select_admin" ON public.department_workflows
    FOR SELECT
    USING (
        public.has_platform_permission('platform.admin')
        OR public.has_platform_permission('department.' || department_code || '.read')
        OR public.has_platform_permission('audit.read')
    );

DROP POLICY IF EXISTS "department_workflows_insert_admin" ON public.department_workflows;
CREATE POLICY "department_workflows_insert_admin" ON public.department_workflows
    FOR INSERT
    WITH CHECK (
        public.has_platform_permission('platform.admin')
        OR public.has_platform_permission('department.' || department_code || '.manage')
        OR public.has_platform_permission('department.' || department_code || '.read')
    );

DROP POLICY IF EXISTS "department_workflows_update_admin" ON public.department_workflows;
CREATE POLICY "department_workflows_update_admin" ON public.department_workflows
    FOR UPDATE
    USING (
        public.has_platform_permission('platform.admin')
        OR public.has_platform_permission('founder.override')
        OR public.has_platform_permission('department.' || department_code || '.manage')
    )
    WITH CHECK (
        public.has_platform_permission('platform.admin')
        OR public.has_platform_permission('founder.override')
        OR public.has_platform_permission('department.' || department_code || '.manage')
    );

CREATE OR REPLACE FUNCTION public.touch_department_workflow_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_department_workflows_updated_at ON public.department_workflows;
CREATE TRIGGER trg_department_workflows_updated_at
    BEFORE UPDATE ON public.department_workflows
    FOR EACH ROW EXECUTE FUNCTION public.touch_department_workflow_updated_at();
