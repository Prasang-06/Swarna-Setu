import { describe, it, expect, vi } from "vitest";

// Mock server-only marker for Vitest Node environment so server modules can be tested in isolation
vi.mock("server-only", () => ({}));

import {
  sanitizeReturnUrl,
  hasPlatformRole,
  isShopMember,
  isShopOwner,
  hasActiveAccount,
  type AppSession,
} from "@/lib/auth/session";
import { classifyRoute } from "@/middleware";
import {
  validateCustomerAccess,
  validateSellerAccess,
  validateAdminAccess,
} from "@/lib/auth/guards";
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import {
  isSupabasePublicConfigured,
  SUPABASE_CONFIG_FRIENDLY_MESSAGE,
} from "@/lib/supabase/config";

describe("Module 03: Authentication, Session & Route Protection Suite", () => {
  // ---------------------------------------------------------------------------
  // 1. Return URL Sanitization (Open-Redirect Prevention)
  // ---------------------------------------------------------------------------
  describe("1. Open-Redirect Prevention (sanitizeReturnUrl)", () => {
    it("preserves valid relative paths", () => {
      expect(sanitizeReturnUrl("/customer/account", "/")).toBe("/customer/account");
      expect(sanitizeReturnUrl("/seller/dashboard", "/")).toBe("/seller/dashboard");
      expect(sanitizeReturnUrl("/category/rings?sort=price", "/")).toBe("/category/rings?sort=price");
    });

    it("falls back to default URL when input is missing or empty", () => {
      expect(sanitizeReturnUrl(null, "/fallback")).toBe("/fallback");
      expect(sanitizeReturnUrl(undefined, "/fallback")).toBe("/fallback");
      expect(sanitizeReturnUrl("", "/fallback")).toBe("/fallback");
      expect(sanitizeReturnUrl("   ", "/fallback")).toBe("/fallback");
    });

    it("rejects protocol-relative open-redirect URLs", () => {
      expect(sanitizeReturnUrl("//attacker.com", "/")).toBe("/");
      expect(sanitizeReturnUrl("//evil.example.org/steal", "/home")).toBe("/home");
      expect(sanitizeReturnUrl("/\\evil.com", "/")).toBe("/");
    });

    it("rejects absolute URLs with external protocols", () => {
      expect(sanitizeReturnUrl("https://attacker.com", "/")).toBe("/");
      expect(sanitizeReturnUrl("http://evil.com/login", "/")).toBe("/");
      expect(sanitizeReturnUrl("javascript:alert(1)", "/")).toBe("/");
      expect(sanitizeReturnUrl("data:text/html,evil", "/")).toBe("/");
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Edge Middleware Route Classification Matrix (HIGH-01)
  // ---------------------------------------------------------------------------
  describe("2. Route Protection Classifier (classifyRoute - HIGH-01)", () => {
    it("correctly identifies public store & informational routes", () => {
      expect(classifyRoute("/")).toBe("public");
      expect(classifyRoute("/category/necklaces")).toBe("public");
      expect(classifyRoute("/product/prod-123")).toBe("public");
      expect(classifyRoute("/shops/sona-heritage")).toBe("public");
      expect(classifyRoute("/legal/privacy")).toBe("public");
      expect(classifyRoute("/compare")).toBe("public");
    });

    it("correctly identifies unauthenticated login & register entry points", () => {
      expect(classifyRoute("/customer/login")).toBe("auth_entry");
      expect(classifyRoute("/customer/register")).toBe("auth_entry");
      expect(classifyRoute("/seller/login")).toBe("auth_entry");
      expect(classifyRoute("/seller/register")).toBe("auth_entry");
      expect(classifyRoute("/seller/accept-invite")).toBe("auth_entry");
      expect(classifyRoute("/admin/login")).toBe("auth_entry");
    });

    // Requirement 1: /admin unauthenticated access
    it("classifies exact /admin and subpaths as admin_protected", () => {
      expect(classifyRoute("/admin")).toBe("admin_protected");
      expect(classifyRoute("/admin/dashboard")).toBe("admin_protected");
      expect(classifyRoute("/admin/settings")).toBe("admin_protected");
      expect(classifyRoute("/admin/users")).toBe("admin_protected");
    });

    // Requirement 2: /seller unauthenticated access
    it("classifies exact /seller and subpaths as seller_protected", () => {
      expect(classifyRoute("/seller")).toBe("seller_protected");
      expect(classifyRoute("/seller/dashboard")).toBe("seller_protected");
      expect(classifyRoute("/seller/catalogue")).toBe("seller_protected");
      expect(classifyRoute("/seller/orders")).toBe("seller_protected");
    });

    // Requirement 3: /customer unauthenticated access
    it("classifies exact /customer and subpaths as customer_protected", () => {
      expect(classifyRoute("/customer")).toBe("customer_protected");
      expect(classifyRoute("/customer/account")).toBe("customer_protected");
      expect(classifyRoute("/customer/bookings")).toBe("customer_protected");
      expect(classifyRoute("/customer/wishlist")).toBe("customer_protected");
    });

    // Requirement 4: /account access according to its intended route classification
    it("classifies exact /account and subpaths as customer_protected", () => {
      expect(classifyRoute("/account")).toBe("customer_protected");
      expect(classifyRoute("/account/orders")).toBe("customer_protected");
      expect(classifyRoute("/account/settings")).toBe("customer_protected");
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Server-Side Role Authorisation & Tenancy Bounds (HIGH-02 & MED-02)
  // ---------------------------------------------------------------------------
  describe("3. Server-Side Role Authorisation & Boundaries (HIGH-02 & MED-02)", () => {
    const activeCustomerSession: AppSession = {
      user: { id: "user-cust-1", email: "customer@example.com" },
      profile: {
        id: "user-cust-1",
        displayName: "Priya Customer",
        email: "customer@example.com",
        phone: "+91 99999 11111",
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };

    const activeSellerSession: AppSession = {
      user: { id: "user-sel-1", email: "seller@example.com" },
      profile: {
        id: "user-sel-1",
        displayName: "Sona Seller",
        email: "seller@example.com",
        phone: "+91 98000 00000",
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: "mem-sona",
          shopId: "shop-sona",
          role: "owner",
          status: "active",
          shop: {
            id: "shop-sona",
            slug: "sona-jewels",
            displayName: "Sona Jewels",
            verificationStatus: "verified",
            sellingStatus: "active",
          },
        },
      ],
      platformRoles: [],
    };

    const activeAdminSession: AppSession = {
      user: { id: "user-adm-1", email: "admin@example.com" },
      profile: {
        id: "user-adm-1",
        displayName: "Operations Admin",
        email: "admin@example.com",
        phone: "+91 91111 22222",
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: ["ops_admin"],
    };

    // Requirement 5: Authenticated customer denied admin access
    it("denies authenticated customer access to admin portal", () => {
      expect(hasPlatformRole(activeCustomerSession, "super_admin")).toBe(false);
      expect(hasPlatformRole(activeCustomerSession, "ops_admin")).toBe(false);
      const decision = validateAdminAccess(activeCustomerSession);
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe("forbidden");
    });

    // Requirement 6: Authenticated customer denied seller access
    it("denies authenticated customer access to seller portal", () => {
      expect(isShopMember(activeCustomerSession, "shop-sona")).toBe(false);
      const decision = validateSellerAccess(activeCustomerSession);
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe("no_active_shop");
    });

    // Requirement 7: Seller without active shop membership denied seller access
    it("denies seller without active shop membership seller portal access", () => {
      const inactiveSellerSession: AppSession = {
        ...activeSellerSession,
        shopMemberships: [
          {
            ...activeSellerSession.shopMemberships[0],
            status: "suspended",
          },
        ],
      };
      const decision = validateSellerAccess(inactiveSellerSession);
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe("no_active_shop");
    });

    // Requirement 8: Seller from Shop A denied access to Shop B
    it("denies seller from Shop A access to Shop B", () => {
      expect(isShopMember(activeSellerSession, "shop-sona")).toBe(true);
      expect(isShopMember(activeSellerSession, "shop-other-b")).toBe(false);

      const shopADecision = validateSellerAccess(activeSellerSession, "shop-sona");
      expect(shopADecision.allowed).toBe(true);

      const shopBDecision = validateSellerAccess(activeSellerSession, "shop-other-b");
      expect(shopBDecision.allowed).toBe(false);
      expect(shopBDecision.reason).toBe("unauthorized_shop");
    });

    // Requirement 9: Admin without required active role denied admin access
    it("denies admin without the specific required active role", () => {
      expect(hasPlatformRole(activeAdminSession, "ops_admin")).toBe(true);
      expect(hasPlatformRole(activeAdminSession, "platform.admin")).toBe(false);

      const generalDecision = validateAdminAccess(activeAdminSession);
      expect(generalDecision.allowed).toBe(true); // Has at least one valid admin role

      const specificDecision = validateAdminAccess(activeAdminSession, "platform.admin");
      expect(specificDecision.allowed).toBe(false);
      expect(specificDecision.reason).toBe("forbidden");
    });

    // Requirement 10: Suspended administrator denied admin access
    it("denies suspended administrator admin portal access", () => {
      const suspendedAdminSession: AppSession = {
        ...activeAdminSession,
        profile: {
          ...activeAdminSession.profile!,
          accountStatus: "suspended",
        },
      };
      expect(hasActiveAccount(suspendedAdminSession)).toBe(false);
      expect(hasPlatformRole(suspendedAdminSession, "ops_admin")).toBe(false);
      expect(hasPlatformRole(suspendedAdminSession, "super_admin")).toBe(false);

      const decision = validateAdminAccess(suspendedAdminSession);
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe("account_inactive");
    });

    // Requirement 11: Suspended seller denied seller access
    it("denies suspended seller access to seller portal and shop ownership checks", () => {
      const suspendedSellerSession: AppSession = {
        ...activeSellerSession,
        profile: {
          ...activeSellerSession.profile!,
          accountStatus: "suspended",
        },
      };
      expect(hasActiveAccount(suspendedSellerSession)).toBe(false);
      expect(isShopMember(suspendedSellerSession, "shop-sona")).toBe(false);
      expect(isShopOwner(suspendedSellerSession, "shop-sona")).toBe(false);

      const decision = validateSellerAccess(suspendedSellerSession);
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe("account_inactive");
    });

    // Requirement 12: Revoked membership denied access
    it("denies access to revoked shop memberships", () => {
      const revokedSession: AppSession = {
        ...activeSellerSession,
        shopMemberships: [
          {
            ...activeSellerSession.shopMemberships[0],
            status: "revoked",
          },
        ],
      };
      expect(isShopMember(revokedSession, "shop-sona")).toBe(false);
      expect(isShopOwner(revokedSession, "shop-sona")).toBe(false);
      const decision = validateSellerAccess(revokedSession, "shop-sona");
      expect(decision.allowed).toBe(false);
    });

    // Requirement 13: Missing profile fails closed
    it("fails closed when user profile is missing or null", () => {
      const missingProfileSession: AppSession = {
        user: { id: "user-orphan", email: "orphan@example.com" },
        profile: null,
        shopMemberships: activeSellerSession.shopMemberships,
        platformRoles: ["super_admin"],
      };

      expect(hasActiveAccount(missingProfileSession)).toBe(false);
      expect(hasPlatformRole(missingProfileSession, "super_admin")).toBe(false);
      expect(isShopMember(missingProfileSession, "shop-sona")).toBe(false);
      expect(isShopOwner(missingProfileSession, "shop-sona")).toBe(false);

      expect(validateCustomerAccess(missingProfileSession).allowed).toBe(false);
      expect(validateSellerAccess(missingProfileSession).allowed).toBe(false);
      expect(validateAdminAccess(missingProfileSession).allowed).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Supabase Client Factories, Isolation & Config Error Handling
  // ---------------------------------------------------------------------------
  describe("4. Supabase Client Factories & Secret Isolation (MED-01 & LOW-01)", () => {
    it("browser client factory returns an active Supabase client instance in test environment", () => {
      const client = createBrowserSupabase();
      expect(client).toBeDefined();
      expect(typeof client.auth.signInWithPassword).toBe("function");
      expect(typeof client.auth.signOut).toBe("function");
    });

    // Requirement 14: Server-only module isolation
    it("admin client factory rejects execution if invoked in browser contexts", () => {
      const target = globalThis as unknown as Record<string, unknown>;
      target.window = {};
      try {
        expect(() => createAdminClient()).toThrow(/SECURITY VIOLATION/);
      } finally {
        delete target.window;
      }
    });

    it("admin client factory requires SUPABASE_SERVICE_ROLE_KEY", () => {
      const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      try {
        expect(() => createAdminClient()).toThrow(/CONFIGURATION ERROR/);
      } finally {
        if (originalKey) {
          process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
        }
      }
    });

    // Requirement 15: Missing production Supabase key produces explicit configuration error
    it("throws explicit configuration error in production if NEXT_PUBLIC_SUPABASE_ANON_KEY is missing", () => {
      const prevEnv = process.env.NODE_ENV;
      const prevAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      const envTarget = process.env as Record<string, string | undefined>;

      try {
        // Simulate production environment with missing anon key
        envTarget.NODE_ENV = "production";
        delete envTarget.NEXT_PUBLIC_SUPABASE_ANON_KEY;

        expect(() => createBrowserSupabase()).toThrow(
          "[CONFIGURATION ERROR] NEXT_PUBLIC_SUPABASE_ANON_KEY is required in production."
        );

        expect(isSupabasePublicConfigured()).toBe(false);
        const mapped = mapDatabaseError(
          new Error("[CONFIGURATION ERROR] NEXT_PUBLIC_SUPABASE_ANON_KEY is required in production.")
        );
        expect(mapped.code).toBe("AUTH_NOT_CONFIGURED");
        expect(mapped.message).toBe(SUPABASE_CONFIG_FRIENDLY_MESSAGE);
      } finally {
        envTarget.NODE_ENV = prevEnv;
        if (prevAnon) {
          envTarget.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevAnon;
        }
      }
    });
  });
});
