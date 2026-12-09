import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const {
  mockAssertPlatformPermission,
  mockAssertNotShowroomAffiliate,
  mockShopFindUnique,
  mockShopUpdate,
  mockShopUpdateMany,
  mockOnboardingUpdateMany,
  mockStatusHistoryCreate,
  mockAuditLogCreate,
  mockShopBranchFindMany,
  mockTx,
} = vi.hoisted(() => {
  const shopUpdate = vi.fn();
  const shopUpdateMany = vi.fn();
  const onboardingUpdateMany = vi.fn();
  const statusHistoryCreate = vi.fn();
  const auditLogCreate = vi.fn();
  const shopBranchFindMany = vi.fn();
  return {
    mockAssertPlatformPermission: vi.fn(),
    mockAssertNotShowroomAffiliate: vi.fn(),
    mockShopFindUnique: vi.fn(),
    mockShopUpdate: shopUpdate,
    mockShopUpdateMany: shopUpdateMany,
    mockOnboardingUpdateMany: onboardingUpdateMany,
    mockStatusHistoryCreate: statusHistoryCreate,
    mockAuditLogCreate: auditLogCreate,
    mockShopBranchFindMany: shopBranchFindMany,
    mockTx: {
      shop: { update: shopUpdate, updateMany: shopUpdateMany },
      shopOnboardingApplication: { updateMany: onboardingUpdateMany },
      shopStatusHistory: { create: statusHistoryCreate },
      auditLog: { create: auditLogCreate },
      shopBranch: { findMany: shopBranchFindMany },
    },
  };
});

vi.mock("@/lib/admin/permissions", () => ({
  assertPlatformPermission: mockAssertPlatformPermission,
  assertNotShowroomAffiliate: mockAssertNotShowroomAffiliate,
  assertBaselineAdminAccess: mockAssertPlatformPermission,
  sanitizeAuditMetadata: (val: unknown) => val,
}));

vi.mock("@/lib/db", () => ({
  db: {
    shop: {
      findUnique: mockShopFindUnique,
    },
    shopBranch: {
      findMany: mockShopBranchFindMany,
    },
    $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
  },
}));

vi.mock("@/lib/analytics/events", () => ({
  trackTrustedServerAnalyticsEvent: vi.fn(),
}));

vi.mock("@/lib/notifications/service", () => ({
  dispatchShopStaffNotification: vi.fn(async () => undefined),
}));

import { verifyShopAction } from "@/actions/admin";
import { executeShowroomGovernanceDecisionAction } from "@/actions/admin-governance";

const DEMO_SHOP_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_USER_ID = "22222222-2222-4222-8222-222222222222";

describe("Admin verification with 0 physical branches override", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertPlatformPermission.mockResolvedValue({
      session: { user: { id: ADMIN_USER_ID } },
      primaryRole: "founder_cto",
    });
    mockAssertNotShowroomAffiliate.mockResolvedValue(undefined);
    mockShopFindUnique.mockResolvedValue({
      id: DEMO_SHOP_ID,
      verificationStatus: "submitted",
      sellingStatus: "pending",
      updatedAt: new Date("2026-12-09T18:00:00.000Z"),
    });
    mockShopBranchFindMany.mockResolvedValue([]);
    mockShopUpdate.mockResolvedValue({});
    mockShopUpdateMany.mockResolvedValue({ count: 1 });
    mockOnboardingUpdateMany.mockResolvedValue({ count: 1 });
    mockStatusHistoryCreate.mockResolvedValue({});
    mockAuditLogCreate.mockResolvedValue({});
  });

  it("blocks 0-branch verification by default on both verifyShopAction and governance approve", async () => {
    const res1 = await verifyShopAction(DEMO_SHOP_ID, "verified", "Verify without override");
    expect(res1.success).toBe(false);
    if (!res1.success) {
      expect(res1.error.code).toBe("VALIDATION_FAILED");
    }

    const res2 = await executeShowroomGovernanceDecisionAction({
      shopId: DEMO_SHOP_ID,
      decision: "approve",
      reason: "Approve without override",
    });
    expect(res2.success).toBe(false);
    if (!res2.success) {
      expect(res2.error.code).toBe("VALIDATION_FAILED");
    }
    expect(mockShopUpdate).not.toHaveBeenCalled();
    expect(mockShopUpdateMany).not.toHaveBeenCalled();
  });

  it("allows verifying and activating a 0-branch showroom when allowWithoutPhysicalBranch is enabled and logs override", async () => {
    const res1 = await verifyShopAction(DEMO_SHOP_ID, "verified", "Demo profile override approved", {
      allowWithoutPhysicalBranch: true,
    });
    expect(res1.success).toBe(true);
    if (res1.success) {
      expect(res1.data.verificationStatus).toBe("verified");
      expect(res1.data.sellingStatus).toBe("active");
    }
    expect(mockAuditLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          afterState: expect.objectContaining({
            verificationStatus: "verified",
            sellingStatus: "active",
            branchRequirementOverridden: true,
          }),
        }),
      })
    );

    vi.clearAllMocks();
    mockAssertPlatformPermission.mockResolvedValue({
      session: { user: { id: ADMIN_USER_ID } },
      primaryRole: "founder_ceo",
    });
    mockAssertNotShowroomAffiliate.mockResolvedValue(undefined);
    mockShopFindUnique.mockResolvedValue({
      id: DEMO_SHOP_ID,
      verificationStatus: "not_submitted",
      sellingStatus: "pending",
      updatedAt: new Date("2026-12-09T18:00:00.000Z"),
    });
    mockShopUpdateMany.mockResolvedValue({ count: 1 });
    mockOnboardingUpdateMany.mockResolvedValue({ count: 1 });
    mockStatusHistoryCreate.mockResolvedValue({});
    mockAuditLogCreate.mockResolvedValue({});

    const res2 = await executeShowroomGovernanceDecisionAction({
      shopId: DEMO_SHOP_ID,
      decision: "approve",
      reason: "Demo profile approved via dossier",
      allowWithoutPhysicalBranch: true,
    });
    expect(res2.success).toBe(true);
    if (res2.success) {
      expect(res2.data.verificationStatus).toBe("verified");
      expect(res2.data.sellingStatus).toBe("active");
    }
    expect(mockAuditLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          afterState: expect.objectContaining({
            branchRequirementOverridden: true,
          }),
        }),
      })
    );
  });
});
