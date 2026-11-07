import { describe, it, expect } from "vitest";
import {
  sanitizeReturnUrl,
  hasPlatformRole,
  isShopMember,
  isShopOwner,
  type AppSession,
} from "@/lib/auth/session";
import { classifyRoute } from "@/middleware";
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";
import { createAdminClient } from "@/lib/supabase/admin";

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
  // 2. Edge Middleware Route Classification Matrix
  // ---------------------------------------------------------------------------
  describe("2. Route Protection Classifier (classifyRoute)", () => {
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
      expect(classifyRoute("/admin/login")).toBe("auth_entry");
    });

    it("correctly identifies protected customer routes", () => {
      expect(classifyRoute("/customer/account")).toBe("customer_protected");
      expect(classifyRoute("/customer/bookings")).toBe("customer_protected");
      expect(classifyRoute("/customer/wishlist")).toBe("customer_protected");
    });

    it("correctly identifies protected jeweller/seller routes", () => {
      expect(classifyRoute("/seller/dashboard")).toBe("seller_protected");
      expect(classifyRoute("/seller/catalogue")).toBe("seller_protected");
      expect(classifyRoute("/seller/orders")).toBe("seller_protected");
    });

    it("correctly identifies protected platform admin routes", () => {
      expect(classifyRoute("/admin/dashboard")).toBe("admin_protected");
      expect(classifyRoute("/admin/settings")).toBe("admin_protected");
      expect(classifyRoute("/admin/users")).toBe("admin_protected");
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Session & Role Resolution Helpers
  // ---------------------------------------------------------------------------
  describe("3. Role and Membership Authorization Checks", () => {
    const mockSession: AppSession = {
      user: { id: "user-1", email: "jeweller@example.com" },
      profile: {
        id: "user-1",
        displayName: "Sona Jeweller",
        email: "jeweller@example.com",
        phone: "+91 98000 00000",
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: "mem-1",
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
        {
          id: "mem-2",
          shopId: "shop-other",
          role: "staff",
          status: "active",
          shop: {
            id: "shop-other",
            slug: "other-jewels",
            displayName: "Other Jewels",
            verificationStatus: "verified",
            sellingStatus: "active",
          },
        },
      ],
      platformRoles: ["ops_admin"],
    };

    it("evaluates platform roles with super_admin fallback inheritance", () => {
      expect(hasPlatformRole(mockSession, "ops_admin")).toBe(true);
      expect(hasPlatformRole(mockSession, "finance_admin")).toBe(false);

      const superAdminSession: AppSession = {
        ...mockSession,
        platformRoles: ["super_admin"],
      };
      expect(hasPlatformRole(superAdminSession, "finance_admin")).toBe(true);
      expect(hasPlatformRole(superAdminSession, "platform.admin")).toBe(true);
    });

    it("evaluates shop membership tenancy boundaries", () => {
      expect(isShopMember(mockSession, "shop-sona")).toBe(true);
      expect(isShopMember(mockSession, "shop-other")).toBe(true);
      expect(isShopMember(mockSession, "shop-unauthorized")).toBe(false);
    });

    it("evaluates shop owner privilege boundaries", () => {
      expect(isShopOwner(mockSession, "shop-sona")).toBe(true);
      expect(isShopOwner(mockSession, "shop-other")).toBe(false); // Staff, not owner
      expect(isShopOwner(mockSession, "shop-unauthorized")).toBe(false);
    });

    it("gracefully returns false for null sessions", () => {
      expect(hasPlatformRole(null, "super_admin")).toBe(false);
      expect(isShopMember(null, "shop-sona")).toBe(false);
      expect(isShopOwner(null, "shop-sona")).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Supabase Client Initialization & Security Safeguards
  // ---------------------------------------------------------------------------
  describe("4. Supabase Client Factories & Secret Isolation", () => {
    it("browser client factory returns a Supabase instance", () => {
      const client = createBrowserSupabase();
      expect(client).toBeDefined();
      expect(typeof client.auth.signInWithPassword).toBe("function");
      expect(typeof client.auth.signOut).toBe("function");
    });

    it("admin client factory rejects execution if called in browser contexts", () => {
      // Temporarily simulate browser window presence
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
  });
});
