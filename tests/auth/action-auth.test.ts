import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock server-only marker for Vitest Node environment
vi.mock("server-only", () => ({}));

import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import {
  assertAuthenticatedUser,
  assertShopMember,
  assertShopOwner,
  assertOperationPermission,
} from "@/lib/auth/action-auth";
import {
  UnauthorizedError,
  ForbiddenError,
  TenantIsolationError,
} from "@/lib/errors/app-error";

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentSession: vi.fn(),
  };
});

const mockedGetCurrentSession = vi.mocked(getCurrentSession);

function buildMockSession(overrides: Partial<AppSession> = {}): AppSession {
  return {
    user: {
      id: "usr-12345",
      email: "jeweller@example.com",
    },
    profile: {
      id: "usr-12345",
      displayName: "Heritage Jewellers",
      email: "jeweller@example.com",
      phone: "+919876543210",
      accountStatus: "active",
      avatarPath: null,
    },
    shopMemberships: [
      {
        id: "mem-001",
        shopId: "shop-alpha",
        role: "owner",
        status: "active",
        shop: {
          id: "shop-alpha",
          slug: "alpha-jewellers",
          displayName: "Alpha Jewellers",
          verificationStatus: "verified",
          sellingStatus: "active",
        },
      },
    ],
    platformRoles: [],
    ...overrides,
  };
}

describe("Server Action Security Assertions (action-auth.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. assertAuthenticatedUser", () => {
    it("fails closed with UnauthorizedError when session is null", async () => {
      mockedGetCurrentSession.mockResolvedValue(null);

      await expect(assertAuthenticatedUser()).rejects.toThrow(UnauthorizedError);
      await expect(assertAuthenticatedUser()).rejects.toThrow(/Authentication required/);
    });

    it("fails closed with ForbiddenError when user profile is suspended or inactive", async () => {
      const suspendedSession = buildMockSession({
        profile: {
          id: "usr-12345",
          displayName: "Suspended User",
          email: "suspended@example.com",
          phone: null,
          accountStatus: "suspended",
          avatarPath: null,
        },
      });
      mockedGetCurrentSession.mockResolvedValue(suspendedSession);

      await expect(assertAuthenticatedUser()).rejects.toThrow(ForbiddenError);
      await expect(assertAuthenticatedUser()).rejects.toThrow(/suspended or inactive/);
    });

    it("succeeds and returns session when user has active session and profile", async () => {
      const activeSession = buildMockSession();
      mockedGetCurrentSession.mockResolvedValue(activeSession);

      const session = await assertAuthenticatedUser();
      expect(session).toEqual(activeSession);
      expect(session.user.id).toBe("usr-12345");
    });
  });

  describe("2. assertShopMember (Tenant Isolation Boundary)", () => {
    it("throws TenantIsolationError when targetShopId is missing or empty", async () => {
      await expect(assertShopMember("")).rejects.toThrow(TenantIsolationError);
      // @ts-expect-error testing null input
      await expect(assertShopMember(null)).rejects.toThrow(TenantIsolationError);
    });

    it("blocks cross-tenant access when caller is not a member of target showroom", async () => {
      const session = buildMockSession({
        shopMemberships: [
          {
            id: "mem-001",
            shopId: "shop-alpha",
            role: "owner",
            status: "active",
            shop: {
              id: "shop-alpha",
              slug: "alpha-jewellers",
              displayName: "Alpha Jewellers",
              verificationStatus: "verified",
              sellingStatus: "active",
            },
          },
        ],
      });
      mockedGetCurrentSession.mockResolvedValue(session);

      // Caller attempts to access shop-beta
      await expect(assertShopMember("shop-beta")).rejects.toThrow(TenantIsolationError);
      await expect(assertShopMember("shop-beta")).rejects.toThrow(/shop-beta/);
    });

    it("succeeds when caller has active membership in target showroom", async () => {
      const session = buildMockSession();
      mockedGetCurrentSession.mockResolvedValue(session);

      const resolved = await assertShopMember("shop-alpha");
      expect(resolved.user.id).toBe("usr-12345");
    });
  });

  describe("3. assertShopOwner (Showroom Owner Privilege Guard)", () => {
    it("fails closed with ForbiddenError when caller is staff member but not owner", async () => {
      const staffSession = buildMockSession({
        shopMemberships: [
          {
            id: "mem-002",
            shopId: "shop-alpha",
            role: "staff",
            status: "active",
            shop: {
              id: "shop-alpha",
              slug: "alpha-jewellers",
              displayName: "Alpha Jewellers",
              verificationStatus: "verified",
              sellingStatus: "active",
            },
          },
        ],
      });
      mockedGetCurrentSession.mockResolvedValue(staffSession);

      await expect(assertShopOwner("shop-alpha")).rejects.toThrow(ForbiddenError);
      await expect(assertShopOwner("shop-alpha")).rejects.toThrow(/verified Showroom Owner authority/);
    });

    it("succeeds when caller is verified owner of target showroom", async () => {
      const ownerSession = buildMockSession();
      mockedGetCurrentSession.mockResolvedValue(ownerSession);

      const resolved = await assertShopOwner("shop-alpha");
      expect(resolved.user.id).toBe("usr-12345");
    });
  });

  describe("4. assertOperationPermission (Granular Action Permission Hook)", () => {
    it("permits verified owner to execute any showroom operation", async () => {
      const ownerSession = buildMockSession();
      mockedGetCurrentSession.mockResolvedValue(ownerSession);

      const resolved = await assertOperationPermission("shop-alpha", "catalogue.create");
      expect(resolved.user.id).toBe("usr-12345");
    });

    it("permits staff member to execute allowed read operations", async () => {
      const staffSession = buildMockSession({
        shopMemberships: [
          {
            id: "mem-002",
            shopId: "shop-alpha",
            role: "staff",
            status: "active",
            shop: {
              id: "shop-alpha",
              slug: "alpha-jewellers",
              displayName: "Alpha Jewellers",
              verificationStatus: "verified",
              sellingStatus: "active",
            },
          },
        ],
      });
      mockedGetCurrentSession.mockResolvedValue(staffSession);

      const resolved = await assertOperationPermission("shop-alpha", "catalogue.read");
      expect(resolved.user.id).toBe("usr-12345");
    });

    it("fails closed when staff member attempts restricted mutation without owner authority", async () => {
      const staffSession = buildMockSession({
        shopMemberships: [
          {
            id: "mem-002",
            shopId: "shop-alpha",
            role: "staff",
            status: "active",
            shop: {
              id: "shop-alpha",
              slug: "alpha-jewellers",
              displayName: "Alpha Jewellers",
              verificationStatus: "verified",
              sellingStatus: "active",
            },
          },
        ],
      });
      mockedGetCurrentSession.mockResolvedValue(staffSession);

      await expect(
        assertOperationPermission("shop-alpha", "catalogue.create")
      ).rejects.toThrow(ForbiddenError);
      await expect(
        assertOperationPermission("shop-alpha", "catalogue.create")
      ).rejects.toThrow(/lacks authority for 'catalogue.create'/);
    });

    it("enforces Decision 08 least privilege for MANAGER role (allows read baseline, rejects writes/pricing/team)", async () => {
      const managerSession = buildMockSession({
        shopMemberships: [
          {
            id: "mem-mgr",
            shopId: "shop-alpha",
            role: "manager",
            status: "active",
            shop: {
              id: "shop-alpha",
              slug: "alpha-jewellers",
              displayName: "Alpha Jewellers",
              verificationStatus: "verified",
              sellingStatus: "active",
            },
          },
        ],
      });
      mockedGetCurrentSession.mockResolvedValue(managerSession);

      // Safe read baseline allowed
      await expect(assertOperationPermission("shop-alpha", "catalogue.read")).resolves.toBe(
        managerSession
      );

      // Restricted operations MUST fail closed unless explicitly granted (Decision 08 Open)
      await expect(assertOperationPermission("shop-alpha", "catalogue.create")).rejects.toThrow(
        ForbiddenError
      );
      await expect(assertOperationPermission("shop-alpha", "pricing.manage")).rejects.toThrow(
        ForbiddenError
      );
      await expect(assertOperationPermission("shop-alpha", "quotations.manage")).rejects.toThrow(
        ForbiddenError
      );
      await expect(assertOperationPermission("shop-alpha", "shop.kyc.read")).rejects.toThrow(
        ForbiddenError
      );
      await expect(assertOperationPermission("shop-alpha", "team.manage")).rejects.toThrow(
        ForbiddenError
      );
    });
  });
});

