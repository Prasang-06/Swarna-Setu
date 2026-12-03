import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

import { classifyRoute, getXRobotsTagForPath } from "@/middleware";
import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import { validateAdminAccess, validateCustomerAccess, validateSellerAccess } from "@/lib/auth/guards";
import { getSessionSummaryAction } from "@/actions/auth";
import { processNotificationOutboxAction } from "@/actions/notifications";
import { getShopDeliverySettingsAction, updateShopDeliverySettingsAction } from "@/actions/fulfilment";
import { submitManualSettlementAction } from "@/actions/subscriptions";
import {
  assignPlatformRoleAction,
  listAdminDisputesAction,
  listAdminPaymentsAndRefundsAction,
  listAdminQuotationsAction,
} from "@/actions/admin-operations";
import { attachProductVideoUrlAction } from "@/actions/catalogue";

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentSession: vi.fn(),
  };
});

const mockedGetCurrentSession = vi.mocked(getCurrentSession);

function buildSession(overrides: Partial<AppSession> = {}): AppSession {
  return {
    user: { id: "00000000-0000-4000-8000-000000000101", email: "member@aurivon.test" },
    profile: {
      id: "00000000-0000-4000-8000-000000000101",
      displayName: "Test Member",
      email: "member@aurivon.test",
      phone: "+919876543210",
      accountStatus: "active",
      avatarPath: null,
    },
    shopMemberships: [],
    platformRoles: [],
    ...overrides,
  };
}

describe("Three-Portal Separation, Routing & Authorization Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("classifies protected portal boundaries including /checkout accurately", () => {
    expect(classifyRoute("/customer/account")).toBe("customer_protected");
    expect(classifyRoute("/customer/bookings")).toBe("customer_protected");
    expect(classifyRoute("/account")).toBe("customer_protected");
    expect(classifyRoute("/checkout")).toBe("customer_protected");
    expect(classifyRoute("/seller/dashboard")).toBe("seller_protected");
    expect(classifyRoute("/seller/onboarding")).toBe("seller_protected");
    expect(classifyRoute("/admin/dashboard")).toBe("admin_protected");
    expect(classifyRoute("/login")).toBe("auth_entry");
    expect(classifyRoute("/register")).toBe("auth_entry");
    expect(classifyRoute("/forgot-password")).toBe("auth_entry");
    expect(classifyRoute("/reset-password")).toBe("auth_entry");
    expect(classifyRoute("/customer/login")).toBe("auth_entry");
    expect(classifyRoute("/seller/login")).toBe("auth_entry");
    expect(classifyRoute("/admin/login")).toBe("auth_entry");
    expect(getXRobotsTagForPath("/login")).toBe("noindex, nofollow");
    expect(getXRobotsTagForPath("/register")).toBe("noindex, nofollow");
    expect(getXRobotsTagForPath("/forgot-password")).toBe("noindex, nofollow");
    expect(getXRobotsTagForPath("/checkout")).toBe("noindex, nofollow");
  });

  it("derives availablePortals server-side without elevating privileges", async () => {
    // Pure customer
    mockedGetCurrentSession.mockResolvedValueOnce(buildSession());
    const custSummary = await getSessionSummaryAction();
    expect(custSummary.success).toBe(true);
    if (custSummary.success) {
      expect(custSummary.data.portalRole).toBe("customer");
      expect(custSummary.data.availablePortals).toEqual(["customer"]);
    }

    // Dual-role Seller + Customer
    mockedGetCurrentSession.mockResolvedValueOnce(
      buildSession({
        shopMemberships: [
          {
            id: "mem-1",
            shopId: "00000000-0000-4000-8000-000000000201",
            role: "owner",
            status: "active",
            shop: {
              id: "00000000-0000-4000-8000-000000000201",
              slug: "test-showroom",
              displayName: "Test Showroom",
              verificationStatus: "verified",
              sellingStatus: "active",
            },
          },
        ],
      })
    );
    const sellerSummary = await getSessionSummaryAction();
    expect(sellerSummary.success).toBe(true);
    if (sellerSummary.success) {
      expect(sellerSummary.data.portalRole).toBe("seller");
      expect(sellerSummary.data.availablePortals).toEqual(["customer", "seller"]);
    }

    // Triple-role Admin + Seller + Customer
    mockedGetCurrentSession.mockResolvedValueOnce(
      buildSession({
        shopMemberships: [
          {
            id: "mem-1",
            shopId: "00000000-0000-4000-8000-000000000201",
            role: "owner",
            status: "active",
            shop: {
              id: "00000000-0000-4000-8000-000000000201",
              slug: "test-showroom",
              displayName: "Test Showroom",
              verificationStatus: "verified",
              sellingStatus: "active",
            },
          },
        ],
        platformRoles: ["ops_admin"],
      })
    );
    const adminSummary = await getSessionSummaryAction();
    expect(adminSummary.success).toBe(true);
    if (adminSummary.success) {
      expect(adminSummary.data.portalRole).toBe("admin");
      expect(adminSummary.data.availablePortals).toEqual(["customer", "seller", "admin"]);
    }
  });

  it("enforces fail-closed portal decisions for guest, customer, seller, and suspended users", () => {
    expect(validateCustomerAccess(null).allowed).toBe(false);
    expect(validateSellerAccess(buildSession()).allowed).toBe(false);
    expect(validateAdminAccess(buildSession()).allowed).toBe(false);
    expect(
      validateAdminAccess(
        buildSession({
          platformRoles: ["custom_governance_role"],
          platformPermissions: ["audit.read"],
        })
      ).allowed
    ).toBe(true);
    expect(
      validateAdminAccess(
        buildSession({
          platformRoles: ["super_admin"],
          profile: {
            id: "00000000-0000-4000-8000-000000000101",
            displayName: "Suspended Admin",
            email: "admin@aurivon.test",
            phone: null,
            accountStatus: "suspended",
            avatarPath: null,
          },
        })
      ).allowed
    ).toBe(false);
  });

  it("blocks unauthorized portal/cross-shop server actions", async () => {
    const plainCustomer = buildSession();
    mockedGetCurrentSession.mockResolvedValue(plainCustomer);

    const outboxRes = await processNotificationOutboxAction({});
    expect(outboxRes.success).toBe(false);

    const deliveryReadRes = await getShopDeliverySettingsAction(
      "00000000-0000-4000-8000-000000000201"
    );
    expect(deliveryReadRes.success).toBe(false);

    const deliveryWriteRes = await updateShopDeliverySettingsAction({
      shopId: "00000000-0000-4000-8000-000000000201",
      isEnabled: true,
      rateType: "flat_rate",
      baseCharge: 250,
    });
    expect(deliveryWriteRes.success).toBe(false);

    const paymentsAdminRes = await listAdminPaymentsAndRefundsAction();
    expect(paymentsAdminRes.success).toBe(false);

    const roleGrantRes = await assignPlatformRoleAction({
      email: "member@aurivon.test",
      roleCode: "super_admin",
      reason: "Attempted escalation",
    });
    expect(roleGrantRes.success).toBe(false);

    const adminQuotesRes = await listAdminQuotationsAction();
    expect(adminQuotesRes.success).toBe(false);

    const adminDisputesRes = await listAdminDisputesAction();
    expect(adminDisputesRes.success).toBe(false);

    const crossShopVideoRes = await attachProductVideoUrlAction(
      "00000000-0000-4000-8000-000000000201",
      "00000000-0000-4000-8000-000000000401",
      { url: "https://cdn.aurivon.test/showcase.mp4" }
    );
    expect(crossShopVideoRes.success).toBe(false);
  });

  it("blocks unauthorized targetShopId even for an active seller belonging to another shop", () => {
    const sellerOfShopA = buildSession({
      shopMemberships: [
        {
          id: "mem-a",
          shopId: "00000000-0000-4000-8000-000000000201",
          role: "owner",
          status: "active",
          shop: {
            id: "00000000-0000-4000-8000-000000000201",
            slug: "shop-a",
            displayName: "Shop A",
            verificationStatus: "verified",
            sellingStatus: "active",
          },
        },
      ],
    });
    expect(validateSellerAccess(sellerOfShopA, "00000000-0000-4000-8000-000000000201").allowed).toBe(true);
    const crossShop = validateSellerAccess(sellerOfShopA, "00000000-0000-4000-8000-000000000999");
    expect(crossShop.allowed).toBe(false);
    expect(crossShop.reason).toBe("unauthorized_shop");
  });

  it("rejects low-privilege staff members submitting subscription manual settlements", async () => {
    const basicStaffSession = buildSession({
      shopMemberships: [
        {
          id: "mem-staff",
          shopId: "00000000-0000-4000-8000-000000000201",
          role: "staff",
          status: "active",
          shop: {
            id: "00000000-0000-4000-8000-000000000201",
            slug: "test-showroom",
            displayName: "Test Showroom",
            verificationStatus: "verified",
            sellingStatus: "active",
          },
        },
      ],
    });
    mockedGetCurrentSession.mockResolvedValue(basicStaffSession);

    const res = await submitManualSettlementAction({
      shopId: "00000000-0000-4000-8000-000000000201",
      invoiceId: "00000000-0000-4000-8000-000000000301",
      amount: 1500,
      settlementType: "manual_bank_transfer",
      manualReference: "UTR-STAFF-BLOCKED",
    });
    expect(res.success).toBe(false);
  });
});
