import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

await vi.hoisted(async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (match) {
        const key = match[1];
        let val = match[2].trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) process.env[key] = val;
      }
    }
  }
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentSession: vi.fn(),
  };
});

import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buildAuthAssurance,
  getCurrentSession,
  hasPlatformRole,
  type AppSession,
} from "@/lib/auth/session";
import { validateAdminAccess } from "@/lib/auth/guards";
import { resolveFounderIdentity } from "@/lib/admin/founder-authority";
import {
  createDepartmentWorkflowReportAction,
  founderOverrideDepartmentWorkflowAction,
  getFounderDepartmentsWorkspaceAction,
  resolveDepartmentWorkflowAction,
  runFounderPaymentReconciliationAction,
} from "@/actions/founder";
import { reviewAdminRefundRequestAction } from "@/actions/admin-operations";
import { reviewManualSettlementAction } from "@/actions/subscriptions";
import { updateAdminPortalMaintenanceAction } from "@/actions/admin-governance";

const mockedGetCurrentSession = vi.mocked(getCurrentSession);

const runTag = randomUUID().slice(0, 8);
const adminClient = createAdminClient();

const ceoUserId = randomUUID();
const ctoUserId = randomUUID();
const financeHeadUserId = randomUUID();
const impostorEmailUserId = randomUUID();
const customerUserId = randomUUID();
const shopOwnerUserId = randomUUID();

const createdShopIds: string[] = [];
const createdOrderIds: string[] = [];
const createdWorkflowIds: string[] = [];
const createdPlanIds: string[] = [];
const createdSubIds: string[] = [];

async function makeUser(id: string, email: string, displayName: string) {
  const { error } = await adminClient.auth.admin.createUser({
    id,
    email,
    password: "FounderTest!2026Password",
    email_confirm: true,
    user_metadata: { full_name: displayName },
  });
  if (error) {
    throw new Error(`Failed creating test user ${email}: ${error.message}`);
  }
  await db.profile.upsert({
    where: { id },
    update: { displayName, email, accountStatus: "active" },
    create: { id, displayName, email, accountStatus: "active" },
  });
}

async function mockSession(
  userId: string,
  options?: { lastSignInAt?: string; aal?: "aal1" | "aal2" }
): Promise<AppSession> {
  const [profile, roleAssignments, memberships] = await Promise.all([
    db.profile.findUnique({ where: { id: userId } }),
    db.platformRoleAssignment.findMany({
      where: { userId, revokedAt: null },
      select: { roleCode: true },
    }),
    db.shopMembership.findMany({
      where: { userId, status: "active", revokedAt: null },
      include: {
        shop: {
          select: {
            id: true,
            slug: true,
            displayName: true,
            verificationStatus: true,
            sellingStatus: true,
          },
        },
      },
    }),
  ]);

  const isActive = profile?.accountStatus === "active";
  const roles = isActive ? roleAssignments.map((r) => r.roleCode) : [];
  let perms: string[] = [];
  if (isActive && roles.length > 0) {
    const rp = await db.platformRolePermission.findMany({
      where: { roleCode: { in: roles } },
      select: { permission: { select: { code: true } } },
    });
    perms = Array.from(new Set(rp.map((x) => x.permission.code)));
  }

  const session: AppSession = {
    user: { id: userId, email: profile?.email ?? undefined },
    profile: profile
      ? {
          id: profile.id,
          displayName: profile.displayName,
          email: profile.email,
          phone: profile.phone,
          accountStatus: profile.accountStatus,
          avatarPath: profile.avatarPath,
        }
      : null,
    shopMemberships: isActive
      ? memberships.map((m) => ({
          id: m.id,
          shopId: m.shopId,
          role: m.role,
          status: m.status,
          shop: m.shop,
        }))
      : [],
    platformRoles: roles,
    platformPermissions: perms,
    authAssurance: buildAuthAssurance(
      options?.lastSignInAt ?? new Date().toISOString(),
      options?.aal ?? "aal1"
    ),
  };

  mockedGetCurrentSession.mockResolvedValue(session);
  return session;
}

describe("AURIVON Two-Founder Equal Authority, 6 Departments & Security Suite", () => {
  beforeAll(async () => {
    await Promise.all([
      makeUser(ceoUserId, `arya.ceo.${runTag}@aurivon.test`, "Arya Gurav (CEO Test)"),
      makeUser(ctoUserId, `prasang.cto.${runTag}@aurivon.test`, "Prasang Borkute (CTO Test)"),
      makeUser(financeHeadUserId, `cfo.${runTag}@aurivon.test`, "Finance Head (Test)"),
      makeUser(impostorEmailUserId, `founder.ceo.spoof.${runTag}@aurivon.test`, "Arya Gurav Spoof"),
      makeUser(customerUserId, `cust.${runTag}@aurivon.test`, "Patron Buyer"),
      makeUser(shopOwnerUserId, `owner.${runTag}@aurivon.test`, "Showroom Owner"),
    ]);

    await db.platformRoleAssignment.createMany({
      data: [
        { userId: ceoUserId, roleCode: "founder_ceo" },
        { userId: ctoUserId, roleCode: "founder_cto" },
        { userId: financeHeadUserId, roleCode: "finance_admin" },
      ],
    });
  });

  afterAll(async () => {
    if (createdWorkflowIds.length > 0) {
      await db.departmentWorkflow.deleteMany({ where: { id: { in: createdWorkflowIds } } }).catch(() => {});
    }
    for (const orderId of createdOrderIds) {
      await db.orderRefundRequest.deleteMany({ where: { orderId } }).catch(() => {});
      await db.payment.deleteMany({ where: { orderId } }).catch(() => {});
      await db.order.deleteMany({ where: { id: orderId } }).catch(() => {});
    }
    for (const subId of createdSubIds) {
      await db.subscriptionPayment.deleteMany({ where: { subscriptionId: subId } }).catch(() => {});
      await db.subscriptionInvoice.deleteMany({ where: { subscriptionId: subId } }).catch(() => {});
      await db.subscriptionHistory.deleteMany({ where: { subscriptionId: subId } }).catch(() => {});
      await db.shopSubscription.deleteMany({ where: { id: subId } }).catch(() => {});
    }
    for (const planId of createdPlanIds) {
      await db.subscriptionPlan.deleteMany({ where: { id: planId } }).catch(() => {});
    }
    for (const shopId of createdShopIds) {
      await db.shopMembership.deleteMany({ where: { shopId } }).catch(() => {});
      await db.shop.deleteMany({ where: { id: shopId } }).catch(() => {});
    }
    await db.platformRoleAssignment
      .deleteMany({
        where: { userId: { in: [ceoUserId, ctoUserId, financeHeadUserId, impostorEmailUserId] } },
      })
      .catch(() => {});
    // Suspend test profiles safely because append-only audit_logs intentionally enforce ON DELETE RESTRICT
    await db.profile
      .updateMany({
        where: {
          id: { in: [ceoUserId, ctoUserId, financeHeadUserId, impostorEmailUserId, customerUserId, shopOwnerUserId] },
        },
        data: { accountStatus: "deactivated" },
      })
      .catch(() => {});
  });

  it("both founders access all 6 departments independently while retaining distinct CEO/CTO identities", async () => {
    const ceoSession = await mockSession(ceoUserId);
    expect(validateAdminAccess(ceoSession).allowed).toBe(true);
    expect(resolveFounderIdentity(ceoSession)).toMatchObject({
      isFounder: true,
      roleCode: "founder_ceo",
      functionalRole: "CEO",
      title: "Co-Founder & CEO",
    });
    expect(hasPlatformRole(ceoSession, "founder_ceo")).toBe(true);
    expect(hasPlatformRole(ceoSession, "founder_cto")).toBe(false);
    expect(hasPlatformRole(ceoSession, "finance_admin")).toBe(true);

    const ceoWorkspace = await getFounderDepartmentsWorkspaceAction();
    expect(ceoWorkspace.success).toBe(true);
    if (ceoWorkspace.success) {
      expect(ceoWorkspace.data.caller.functionalRole).toBe("CEO");
      expect(ceoWorkspace.data.caller.requiresCfoOrCeoApprovalForFounderActions).toBe(false);
      expect(ceoWorkspace.data.departments).toHaveLength(6);
      expect(ceoWorkspace.data.departments.every((d) => d.canRead && d.canManage && d.canOverride)).toBe(true);
    }

    // Even if CEO account is temporarily suspended/offline, CTO retains full independent authority
    await db.profile.update({ where: { id: ceoUserId }, data: { accountStatus: "suspended" } });
    const ctoSession = await mockSession(ctoUserId);
    expect(validateAdminAccess(ctoSession).allowed).toBe(true);
    expect(resolveFounderIdentity(ctoSession)).toMatchObject({
      isFounder: true,
      roleCode: "founder_cto",
      functionalRole: "CTO",
      title: "Co-Founder & CTO",
    });
    expect(hasPlatformRole(ctoSession, "founder_cto")).toBe(true);
    expect(hasPlatformRole(ctoSession, "founder_ceo")).toBe(false);

    const ctoWorkspace = await getFounderDepartmentsWorkspaceAction();
    expect(ctoWorkspace.success).toBe(true);
    if (ctoWorkspace.success) {
      expect(ctoWorkspace.data.caller.functionalRole).toBe("CTO");
      expect(ctoWorkspace.data.departments.map((d) => d.code)).toEqual([
        "executive",
        "finance",
        "operations",
        "marketing",
        "strategy",
        "technology",
      ]);
      expect(ctoWorkspace.data.departments.every((d) => d.canRead && d.canManage && d.canOverride)).toBe(true);
    }

    // Restore CEO status
    await db.profile.update({ where: { id: ceoUserId }, data: { accountStatus: "active" } });
  });

  it("blocks email-only privilege assumptions and restricts non-founder department heads cleanly", async () => {
    await mockSession(impostorEmailUserId);
    const spoofRes = await getFounderDepartmentsWorkspaceAction();
    expect(spoofRes.success).toBe(false);

    await mockSession(financeHeadUserId);
    const cfoWorkspace = await getFounderDepartmentsWorkspaceAction();
    expect(cfoWorkspace.success).toBe(true);
    if (cfoWorkspace.success) {
      expect(cfoWorkspace.data.caller.isFounder).toBe(false);
      const finDept = cfoWorkspace.data.departments.find((d) => d.code === "finance");
      const techDept = cfoWorkspace.data.departments.find((d) => d.code === "technology");
      const mktDept = cfoWorkspace.data.departments.find((d) => d.code === "marketing");
      expect(finDept?.canRead).toBe(true);
      expect(finDept?.canOverride).toBe(false);
      expect(techDept?.canRead).toBe(false);
      expect(mktDept?.canRead).toBe(false);
    }
  });

  it("allows both founders to view all department head reports, exercise Founder Override with separate attribution, and enforce step-up auth", async () => {
    // Finance Head files a report while unavailable for action
    await mockSession(financeHeadUserId);
    const finReport = await createDepartmentWorkflowReportAction({
      departmentCode: "finance",
      title: `Q4 Settlement Escalation ${runTag}`,
      workflowType: "settlement_review",
      priority: "critical",
      headAvailable: false,
      summary: "CFO traveling; escrow bank batch awaiting authorization.",
      reportMetrics: { pendingInr: 250000 },
    });
    expect(finReport.success).toBe(true);
    if (!finReport.success) return;
    createdWorkflowIds.push(finReport.data.id);

    // Operations report logged by CTO
    await mockSession(ctoUserId);
    const opsReport = await createDepartmentWorkflowReportAction({
      departmentCode: "operations",
      title: `Showroom KYC Backlog ${runTag}`,
      workflowType: "operational_takeover",
      priority: "high",
      headAvailable: false,
      summary: "Ops head unavailable; 4 showroom applications stalled.",
    });
    expect(opsReport.success).toBe(true);
    if (!opsReport.success) return;
    createdWorkflowIds.push(opsReport.data.id);

    // Finance Head cannot use Founder Override
    await mockSession(financeHeadUserId);
    const nonFounderOverride = await founderOverrideDepartmentWorkflowAction({
      workflowId: finReport.data.id,
      reason: "Unauthorized non-founder attempt",
    });
    expect(nonFounderOverride.success).toBe(false);

    // Stale CTO session (45 min old, AAL1) MUST fail closed on Founder Override
    const staleDate = new Date(Date.now() - 45 * 60 * 1000).toISOString();
    await mockSession(ctoUserId, { lastSignInAt: staleDate, aal: "aal1" });
    const staleOverride = await founderOverrideDepartmentWorkflowAction({
      workflowId: finReport.data.id,
      reason: "Stale session override attempt",
    });
    expect(staleOverride.success).toBe(false);
    if (!staleOverride.success) {
      expect(staleOverride.error.code).toBe("FORBIDDEN");
    }

    // Stale CTO session WITH MFA (AAL2) MUST succeed independently (no CEO/CFO needed!)
    await mockSession(ctoUserId, { lastSignInAt: staleDate, aal: "aal2" });
    const ctoOverride = await founderOverrideDepartmentWorkflowAction({
      workflowId: finReport.data.id,
      reason: "CTO overriding stalled Finance settlement batch with MFA AAL2",
    });
    expect(ctoOverride.success).toBe(true);
    if (ctoOverride.success) {
      expect(ctoOverride.data.takenOverById).toBe(ctoUserId);
      expect(ctoOverride.data.takenOverByRole).toBe("founder_cto");
      expect(ctoOverride.data.takenOverFunctionalRole).toBe("CTO");
      expect(ctoOverride.data.status).toBe("taken_over");
    }

    // CEO independently overrides the Operations workflow & resolves it
    await mockSession(ceoUserId);
    const ceoOverride = await founderOverrideDepartmentWorkflowAction({
      workflowId: opsReport.data.id,
      reason: "CEO stepping in for Operations KYC queue while head offline",
    });
    expect(ceoOverride.success).toBe(true);
    if (ceoOverride.success) {
      expect(ceoOverride.data.takenOverById).toBe(ceoUserId);
      expect(ceoOverride.data.takenOverByRole).toBe("founder_ceo");
      expect(ceoOverride.data.takenOverFunctionalRole).toBe("CEO");
    }

    const ceoResolve = await resolveDepartmentWorkflowAction({
      workflowId: opsReport.data.id,
      resolutionNotes: "Completed backlog review and cleared verification queue.",
    });
    expect(ceoResolve.success).toBe(true);

    // Verify immutable Audit Logs attribute each Founder separately and never conflate them
    const overrideLogs = await db.auditLog.findMany({
      where: {
        action: "founder.department.override",
        entityId: { in: [finReport.data.id, opsReport.data.id] },
      },
    });
    const finLog = overrideLogs.find((l) => l.entityId === finReport.data.id);
    const opsLog = overrideLogs.find((l) => l.entityId === opsReport.data.id);
    expect(finLog?.actorId).toBe(ctoUserId);
    expect(finLog?.actorRole).toBe("founder_cto");
    expect((finLog?.afterState as Record<string, unknown>)?.founderFunctionalRole).toBe("CTO");
    expect(opsLog?.actorId).toBe(ceoUserId);
    expect(opsLog?.actorRole).toBe("founder_ceo");
    expect((opsLog?.afterState as Record<string, unknown>)?.founderFunctionalRole).toBe("CEO");
  });

  it("allows both founders to execute refunds, settlements, platform settings & payment reconciliation while protecting financial integrity", async () => {
    const shop = await db.shop.create({
      data: {
        slug: `founder-fin-${runTag}`,
        displayName: `Founder Finance Atelier ${runTag}`,
        verificationStatus: "verified",
        sellingStatus: "active",
      },
    });
    createdShopIds.push(shop.id);

    const order = await db.order.create({
      data: {
        orderNumber: `ORD-FND-${runTag.toUpperCase()}`,
        shopId: shop.id,
        customerId: customerUserId,
        fulfilmentType: "in_store_collection",
        status: "payment_confirmed",
        paymentStatus: "paid",
        subtotalAmount: 50000,
        totalAmount: 50000,
        currency: "INR",
        customerName: "Patron Buyer",
        customerEmail: `cust.${runTag}@aurivon.test`,
        customerPhone: "+919823000199",
        collectionPassCode: `PASS-${runTag.toUpperCase()}`,
      },
    });
    createdOrderIds.push(order.id);

    const payment = await db.payment.create({
      data: {
        orderId: order.id,
        shopId: shop.id,
        customerId: customerUserId,
        paymentReference: `PAY-FND-${runTag.toUpperCase()}`,
        amount: 50000,
        currency: "INR",
        provider: "mock_gateway",
        status: "captured",
        capturedAt: new Date(),
      },
    });

    const validRefund = await db.orderRefundRequest.create({
      data: {
        orderId: order.id,
        paymentId: payment.id,
        shopId: shop.id,
        requestedByUserId: customerUserId,
        amount: 10000,
        reason: "Partial stone resizing adjustment refund",
        status: "requested",
      },
    });

    const excessiveRefund = await db.orderRefundRequest.create({
      data: {
        orderId: order.id,
        paymentId: payment.id,
        shopId: shop.id,
        requestedByUserId: customerUserId,
        amount: 60000, // Exceeds 50000 captured payment!
        reason: "Over-limit anomalous refund attempt",
        status: "requested",
      },
    });

    // CTO runs excessive refund -> must fail financial integrity check
    await mockSession(ctoUserId);
    const overLimitRes = await reviewAdminRefundRequestAction({
      refundId: excessiveRefund.id,
      decision: "approved",
      adminNotes: "Testing refund ceiling protection",
    });
    expect(overLimitRes.success).toBe(false);

    // CTO approves valid refund without needing CEO or CFO
    const ctoRefundRes = await reviewAdminRefundRequestAction({
      refundId: validRefund.id,
      decision: "approved",
      adminNotes: "CTO Founder approval after showroom confirmation",
    });
    expect(ctoRefundRes.success).toBe(true);

    // Double review blocked
    const doubleRefund = await reviewAdminRefundRequestAction({
      refundId: validRefund.id,
      decision: "approved",
      adminNotes: "Duplicate approval attempt",
    });
    expect(doubleRefund.success).toBe(false);

    // CEO confirms manual subscription settlement + updates platform maintenance + runs reconciliation
    const plan = await db.subscriptionPlan.create({
      data: {
        code: `FND-PLAN-${runTag}`,
        name: "Founder Test Plan",
        billingInterval: "monthly",
        currency: "INR",
        price: 4999,
        status: "active",
        isPublic: false,
      },
    });
    createdPlanIds.push(plan.id);

    const sub = await db.shopSubscription.create({
      data: {
        shopId: shop.id,
        planId: plan.id,
        status: "past_due",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400_000),
      },
    });
    createdSubIds.push(sub.id);

    const now = new Date();
    const invoice = await db.subscriptionInvoice.create({
      data: {
        subscriptionId: sub.id,
        shopId: shop.id,
        invoiceNumber: `INV-FND-${runTag.toUpperCase()}`,
        amount: 4999,
        currency: "INR",
        periodStart: now,
        periodEnd: new Date(now.getTime() + 30 * 86400_000),
        dueDate: new Date(now.getTime() + 7 * 86400_000),
        status: "open",
      },
    });

    const subPayment = await db.subscriptionPayment.create({
      data: {
        subscriptionId: sub.id,
        invoiceId: invoice.id,
        shopId: shop.id,
        paymentReference: `SUB-PAY-${runTag.toUpperCase()}`,
        amount: 4999,
        currency: "INR",
        provider: "manual_bank_transfer",
        settlementType: "manual_bank_transfer",
        manualReference: "UTR-FOUNDER-TEST-01",
        status: "pending",
      },
    });

    await mockSession(ceoUserId);
    const settlementRes = await reviewManualSettlementAction({
      paymentId: subPayment.id,
      decision: "confirm",
      notes: "CEO verified UTR bank transfer receipt",
    });
    expect(settlementRes.success).toBe(true);
    if (settlementRes.success) {
      expect(settlementRes.data.payment.status).toBe("captured");
      expect(settlementRes.data.subscription.status).toBe("active");
    }

    // Platform settings governance (safe roundtrip toggle)
    const beforeMaint = await db.portalMaintenanceState.findUnique({ where: { portalCode: "customer" } });
    const maintRes = await updateAdminPortalMaintenanceAction({
      portalCode: "customer",
      isMaintenance: beforeMaint?.isMaintenance ?? false,
      message: beforeMaint?.message ?? null,
      reason: "Founder CTO/CEO settings authority verification",
    });
    expect(maintRes.success).toBe(true);

    // Reconciliation run by both founders
    const ceoRecon = await runFounderPaymentReconciliationAction();
    expect(ceoRecon.success).toBe(true);
    if (ceoRecon.success) {
      expect(ceoRecon.data.executedById).toBe(ceoUserId);
      expect(ceoRecon.data.executedByRole).toBe("founder_ceo");
      expect(ceoRecon.data.functionalRole).toBe("CEO");
      expect(ceoRecon.data.refundCeilingAnomaliesCount).toBe(0);
    }

    await mockSession(ctoUserId);
    const ctoRecon = await runFounderPaymentReconciliationAction();
    expect(ctoRecon.success).toBe(true);
    if (ctoRecon.success) {
      expect(ctoRecon.data.executedById).toBe(ctoUserId);
      expect(ctoRecon.data.executedByRole).toBe("founder_cto");
      expect(ctoRecon.data.functionalRole).toBe("CTO");
    }
  });
});
