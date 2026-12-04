import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";

// Mock server-only marker for Vitest Node environment
vi.mock("server-only", () => ({}));

import { db } from "@/lib/db";
import { GET as handleOAuthCallback } from "@/app/auth/callback/route";
import {
  getGoogleOAuthRedirectUrlAction,
  getCustomerProfileAction,
  updateCustomerProfileAction,
} from "@/actions/auth";
import { getCurrentSession } from "@/lib/auth/session";

// Mock Supabase server client and Next.js request cookies for OAuth exchange
const mockExchangeCodeForSession = vi.fn();
const mockSignOut = vi.fn();
const mockGetUser = vi.fn();
const mockRequestCookies = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = mockRequestCookies.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    getAll: () => Array.from(mockRequestCookies.entries()).map(([name, value]) => ({ name, value })),
    set: () => {},
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async (onSetCookie?: (item: { name: string; value: string; options: any }) => void) => ({
    auth: {
      exchangeCodeForSession: async (code: string) => {
        const res = await mockExchangeCodeForSession(code);
        if (onSetCookie && res?.data?.user) {
          onSetCookie({ name: "sb-127-auth-token.0", value: "chunk0", options: { maxAge: 3600, path: "/" } });
          onSetCookie({ name: "sb-127-auth-token.1", value: "chunk1", options: { maxAge: 3600, path: "/" } });
        }
        return res;
      },
      signOut: mockSignOut,
      getUser: mockGetUser,
      signInWithOAuth: vi.fn(async ({ options }: { options?: { redirectTo?: string } }) => ({
        data: { url: `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(options?.redirectTo || "")}` },
        error: null,
      })),
    },
  })),
}));

describe("AURIVON — Google OAuth Sign-In Integration Suite", () => {
  const runId = randomUUID().slice(0, 8);

  const existingCustomerId = randomUUID();
  const suspendedUserId = randomUUID();
  const sellerOwnerId = randomUUID();
  const adminUserId = randomUUID();

  let testShopId = "";

  async function seedUser(id: string, name: string, email: string, accountStatus: string = "active") {
    await db.$executeRawUnsafe(`
      INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
      VALUES ('${id}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '${email}', 'hashed', now(), now(), now())
      ON CONFLICT (id) DO NOTHING;
    `);
    await db.profile.upsert({
      where: { id },
      update: { displayName: name, email, accountStatus },
      create: { id, displayName: name, email, accountStatus },
    });
  }

  beforeAll(async () => {
    // 1. Existing verified customer
    await seedUser(existingCustomerId, "Pre-existing Customer", `oauth-cust-${runId}@aurivon.test`, "active");

    // 2. Suspended user
    await seedUser(suspendedUserId, "Suspended Violator", `oauth-suspended-${runId}@aurivon.test`, "suspended");

    // 3. Jeweller Showroom Owner
    const shop = await db.shop.create({
      data: {
        slug: `oauth-shop-${runId}`,
        displayName: `OAuth Atelier ${runId}`,
        legalName: "OAuth Atelier Private Limited",
        locality: "Sitabuldi",
        contactEmail: `oauth-shop-${runId}@aurivon.test`,
        verificationStatus: "verified",
        sellingStatus: "active",
      },
    });
    testShopId = shop.id;

    await seedUser(sellerOwnerId, "Master Jeweller", `oauth-seller-${runId}@aurivon.test`, "active");

    await db.shopMembership.create({
      data: {
        shopId: testShopId,
        userId: sellerOwnerId,
        role: "owner",
        status: "active",
      },
    });

    // 4. Platform Administrator
    await seedUser(adminUserId, "Super Administrator", `oauth-admin-${runId}@aurivon.test`, "active");

    await db.platformRoleAssignment.create({
      data: {
        userId: adminUserId,
        roleCode: "super_admin",
      },
    });
  });

  afterAll(async () => {
    // Entities use isolated runId; skip deleting records tied to immutable audit logs
    if (testShopId) {
      await db.shopMembership.deleteMany({ where: { shopId: testShopId } });
      await db.shop.deleteMany({ where: { id: testShopId } });
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockSignOut.mockResolvedValue({ error: null });
  });

  // ---------------------------------------------------------------------------
  // 1. OAUTH INITIATION & REDIRECT URL GENERATION
  // ---------------------------------------------------------------------------
  it("generates an environment-aware Google OAuth URL with sanitized returnUrl", async () => {
    const res = await getGoogleOAuthRedirectUrlAction({
      portal: "customer",
      returnUrl: "/customer/orders",
      origin: "http://localhost:3000",
    });

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.url).toContain("https://accounts.google.com");
    expect(res.data.url).toContain(encodeURIComponent("http://localhost:3000/auth/callback"));
    expect(decodeURIComponent(res.data.url)).toContain("portal=customer");
    expect(decodeURIComponent(res.data.url)).toContain("returnUrl=%2Fcustomer%2Forders");
  });

  // ---------------------------------------------------------------------------
  // 2. ERROR & CANCELLATION HANDLING
  // ---------------------------------------------------------------------------
  it("redirects to portal login with oauth_cancelled when user cancels consent", async () => {
    const req = new Request("http://localhost:3000/auth/callback?error=access_denied&portal=customer&returnUrl=/customer/account");
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/login");
    expect(location).toContain("error=oauth_cancelled");
    expect(mockExchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("redirects to portal login with oauth_missing_code when code is omitted", async () => {
    const req = new Request("http://localhost:3000/auth/callback?portal=seller");
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/seller/login");
    expect(location).toContain("error=oauth_missing_code");
    expect(mockExchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("handles code exchange failures by redirecting to portal login with oauth_failed", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { user: null },
      error: new Error("Invalid or expired OAuth authorization code"),
    });

    const req = new Request("http://localhost:3000/auth/callback?code=bad_code_123&portal=customer");
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/login");
    expect(location).toContain("error=oauth_failed");
  });

  // ---------------------------------------------------------------------------
  // 3. NEW CUSTOMER PROVISIONING
  // ---------------------------------------------------------------------------
  it("auto-provisions a new active profile for first-time Google customer and routes to account", async () => {
    const newGoogleUserId = randomUUID();
    const newEmail = `google-new-${runId}@aurivon.test`;

    // In live Supabase, auth.users is created by Supabase Auth before the callback runs
    await db.$executeRawUnsafe(`
      INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
      VALUES ('${newGoogleUserId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '${newEmail}', 'hashed', now(), now(), now())
      ON CONFLICT (id) DO NOTHING;
    `);

    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: newGoogleUserId,
          email: newEmail,
          user_metadata: {
            full_name: "Google Customer One",
            picture: "https://lh3.googleusercontent.com/photo.jpg",
          },
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code&portal=customer`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/customer/account");

    // Verify profile was persisted in database
    const profile = await db.profile.findUnique({ where: { id: newGoogleUserId } });
    expect(profile).not.toBeNull();
    expect(profile?.email).toBe(newEmail);
    expect(profile?.displayName).toBe("Google Customer One");
    expect(profile?.avatarPath).toBe("https://lh3.googleusercontent.com/photo.jpg");
    expect(profile?.accountStatus).toBe("active");

    // Clean up
    await db.profile.delete({ where: { id: newGoogleUserId } });
    await db.$executeRawUnsafe(`DELETE FROM auth.users WHERE id = '${newGoogleUserId}';`);
  });

  // ---------------------------------------------------------------------------
  // 4. RETURNING USER PROFILE PRESERVATION
  // ---------------------------------------------------------------------------
  it("preserves existing profile displayName and does not overwrite with Google metadata", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: existingCustomerId,
          email: `oauth-cust-${runId}@aurivon.test`,
          user_metadata: {
            full_name: "Tampered Name From Google",
          },
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code&portal=customer&returnUrl=/customer/wishlist`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/customer/wishlist");

    const profile = await db.profile.findUnique({ where: { id: existingCustomerId } });
    expect(profile?.displayName).toBe("Pre-existing Customer");
  });

  // ---------------------------------------------------------------------------
  // 5. SUSPENDED ACCOUNT BLOCKING
  // ---------------------------------------------------------------------------
  it("blocks suspended Google accounts, signs out session, and redirects to error view", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: suspendedUserId,
          email: `oauth-suspended-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code&portal=customer`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/login");
    expect(location).toContain("error=account_inactive");
    expect(mockSignOut).toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // 6. ADMIN PRIVILEGE ESCALATION PREVENTION
  // ---------------------------------------------------------------------------
  it("strictly prevents unauthorized Google users from entering Admin console and logs out", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: existingCustomerId, // Ordinary customer without admin role
          email: `oauth-cust-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code&portal=admin`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/admin/login");
    expect(location).toContain("error=forbidden");
    expect(mockSignOut).toHaveBeenCalled();
  });

  it("authenticates authorized platform administrator, records audit log, and routes to dashboard", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: adminUserId,
          email: `oauth-admin-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code&portal=admin`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/admin/dashboard");
    expect(mockSignOut).not.toHaveBeenCalled();

    // Verify audit log entry was created
    const audit = await db.auditLog.findFirst({
      where: { actorId: adminUserId, action: "admin.session.login_oauth" },
    });
    expect(audit).not.toBeNull();
    expect(audit?.reason).toContain("Google OAuth");
  });

  it("reads aurivon_oauth_portal=admin cookie when query param is omitted, rejects non-admin & purges chunked cookies", async () => {
    mockRequestCookies.clear();
    mockRequestCookies.set("aurivon_oauth_portal", "admin");
    mockRequestCookies.set("aurivon_oauth_return_url", "/admin/dashboard");

    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: existingCustomerId,
          email: `oauth-cust-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/admin/login?error=forbidden");
    expect(mockSignOut).toHaveBeenCalled();

    const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    const joined = setCookies.join("; ");
    expect(joined).toContain("sb-127-auth-token.0=;");
    expect(joined).toContain("sb-127-auth-token.1=;");
    expect(joined).toContain("aurivon_oauth_portal=;");
    mockRequestCookies.clear();
  });

  it("routes authorized admin using aurivon_oauth_portal=admin cookie even without ?portal query param", async () => {
    mockRequestCookies.clear();
    mockRequestCookies.set("aurivon_oauth_portal", "admin");

    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: adminUserId,
          email: `oauth-admin-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/admin/dashboard");
    mockRequestCookies.clear();
  });

  // ---------------------------------------------------------------------------
  // 7. JEWELLER ONBOARDING BYPASS PREVENTION
  // ---------------------------------------------------------------------------
  it("routes Google user without showroom membership to /seller/onboarding (prevents KYC bypass)", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: existingCustomerId, // Customer has no shop membership
          email: `oauth-cust-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code&portal=seller`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/seller/onboarding");
  });

  it("routes authorized showroom owner with active membership directly to /seller/dashboard", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: sellerOwnerId,
          email: `oauth-seller-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const req = new Request(`http://localhost:3000/auth/callback?code=valid_code&portal=seller`);
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/seller/dashboard");
  });

  // ---------------------------------------------------------------------------
  // 8. IDEMPOTENT REPEATED LOGINS & PROFILE INTEGRITY
  // ---------------------------------------------------------------------------
  it("ensures repeated Google logins are idempotent and do not create duplicate profiles", async () => {
    const repeatUserId = randomUUID();
    const repeatEmail = `repeat-cust-${runId}@aurivon.test`;

    await db.$executeRawUnsafe(`
      INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
      VALUES ('${repeatUserId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '${repeatEmail}', 'hashed', now(), now(), now())
      ON CONFLICT (id) DO NOTHING;
    `);

    // First login
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: repeatUserId,
          email: repeatEmail,
          user_metadata: { full_name: "Repeat Customer", picture: "https://lh3.googleusercontent.com/avatar.png" },
        },
      },
      error: null,
    });
    const req1 = new Request(`http://localhost:3000/auth/callback?code=code_1&portal=customer`);
    const res1 = await handleOAuthCallback(req1);
    expect(res1.status).toBe(307);

    // Second login (repeat)
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: repeatUserId,
          email: repeatEmail,
          user_metadata: { full_name: "Repeat Customer", picture: "https://lh3.googleusercontent.com/avatar.png" },
        },
      },
      error: null,
    });
    const req2 = new Request(`http://localhost:3000/auth/callback?code=code_2&portal=customer`);
    const res2 = await handleOAuthCallback(req2);
    expect(res2.status).toBe(307);

    // Verify exactly 1 profile exists
    const profiles = await db.profile.findMany({ where: { id: repeatUserId } });
    expect(profiles.length).toBe(1);
    expect(profiles[0].displayName).toBe("Repeat Customer");

    // Clean up
    await db.profile.delete({ where: { id: repeatUserId } });
    await db.$executeRawUnsafe(`DELETE FROM auth.users WHERE id = '${repeatUserId}';`);
  });

  // ---------------------------------------------------------------------------
  // 9. PROFILE SELF-HEALING & RESILIENCE
  // ---------------------------------------------------------------------------
  it("resiliently auto-provisions and self-heals missing profile in getCurrentSession", async () => {
    const unprovisionedUserId = randomUUID();
    const unprovisionedEmail = `orphan-${runId}@aurivon.test`;

    // Seed auth.users to satisfy the foreign key constraint
    await db.$executeRawUnsafe(`
      INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
      VALUES ('${unprovisionedUserId}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '${unprovisionedEmail}', 'hashed', now(), now(), now())
      ON CONFLICT (id) DO NOTHING;
    `);
    // Ensure public.profiles is absent
    await db.profile.deleteMany({ where: { id: unprovisionedUserId } });

    mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: unprovisionedUserId,
          email: unprovisionedEmail,
          user_metadata: { full_name: "Self Healed Customer" },
        },
      },
      error: null,
    });

    const session = await getCurrentSession();
    expect(session).not.toBeNull();
    expect(session?.user.id).toBe(unprovisionedUserId);
    expect(session?.profile).not.toBeNull();
    expect(session?.profile?.displayName).toBe("Self Healed Customer");
    expect(session?.profile?.accountStatus).toBe("active");

    // Clean up
    await db.profile.deleteMany({ where: { id: unprovisionedUserId } });
    await db.$executeRawUnsafe(`DELETE FROM auth.users WHERE id = '${unprovisionedUserId}';`);
  });

  // ---------------------------------------------------------------------------
  // 10. CUSTOMER PROFILE RETRIEVAL & UPDATES
  // ---------------------------------------------------------------------------
  it("retrieves authenticated customer profile via getCustomerProfileAction", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: existingCustomerId,
          email: `oauth-cust-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const res = await getCustomerProfileAction();
    expect(res.success).toBe(true);
    if (!res.success) return;

    expect(res.data.id).toBe(existingCustomerId);
    expect(res.data.email).toBe(`oauth-cust-${runId}@aurivon.test`);
    expect(res.data.displayName).toBe("Pre-existing Customer");
    expect(res.data.accountStatus).toBe("active");
  });

  it("updates customer profile and prevents tampering with protected fields", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: existingCustomerId,
          email: `oauth-cust-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const updateRes = await updateCustomerProfileAction({
      displayName: "Updated Patron Name",
      phone: "9876500001",
    });

    expect(updateRes.success).toBe(true);
    if (!updateRes.success) return;

    expect(updateRes.data.displayName).toBe("Updated Patron Name");
    expect(updateRes.data.phone).toBe("9876500001");
    // Verify protected fields remained unchanged
    expect(updateRes.data.id).toBe(existingCustomerId);
    expect(updateRes.data.email).toBe(`oauth-cust-${runId}@aurivon.test`);
    expect(updateRes.data.accountStatus).toBe("active");

    const inDb = await db.profile.findUnique({ where: { id: existingCustomerId } });
    expect(inDb?.displayName).toBe("Updated Patron Name");
    expect(inDb?.phone).toBe("9876500001");
  });

  // ---------------------------------------------------------------------------
  // 11. STAGE DIAGNOSTICS & COOKIE SAFETY REGRESSIONS
  // ---------------------------------------------------------------------------
  it("classifies missing PKCE verifier cookie separately from generic code exchange failures", async () => {
    mockRequestCookies.clear();
    mockRequestCookies.set("aurivon_oauth_portal", "seller");
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { user: null },
      error: new Error("invalid request: both auth code and code verifier should be non-empty"),
    });

    const req = new Request("http://localhost:3000/auth/callback?code=auth_code_no_verifier");
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location") || "";
    expect(location).toContain("/seller/login");
    expect(location).toContain("error=oauth_failed");
    expect(location).toContain("reason=pkce_verifier_missing");
    mockRequestCookies.clear();
  });

  it("classifies code exchange failures as reason=code_exchange when PKCE verifier cookie exists and purges stale sb-* cookies", async () => {
    mockRequestCookies.clear();
    mockRequestCookies.set("aurivon_oauth_portal", "seller");
    mockRequestCookies.set("sb-kvydt-auth-token-code-verifier", "verifier_secret_value");
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { user: null },
      error: new Error("Token expired or invalid"),
    });

    const req = new Request("http://localhost:3000/auth/callback?code=bad_code_with_verifier");
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    const location = response.headers.get("location") || "";
    expect(location).toContain("/seller/login");
    expect(location).toContain("error=oauth_failed");
    expect(location).toContain("reason=code_exchange");

    const setCookies = response.headers.getSetCookie();
    const verifierCleared = setCookies.find((c) => c.startsWith("sb-kvydt-auth-token-code-verifier="));
    expect(verifierCleared).toBeTruthy();
    expect(verifierCleared).toContain("Max-Age=0");
    mockRequestCookies.clear();
  });

  it("does not forward stale -code-verifier cookies onto authenticated post-login redirect responses", async () => {
    mockRequestCookies.clear();
    mockRequestCookies.set("sb-kvydt-auth-token-code-verifier", "verifier_secret_value");
    mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: sellerOwnerId,
          email: `oauth-seller-${runId}@aurivon.test`,
        },
      },
      error: null,
    });

    const req = new Request("http://localhost:3000/auth/callback?code=valid_seller_code&portal=seller");
    const response = await handleOAuthCallback(req);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/seller/dashboard");

    const setCookies = response.headers.getSetCookie();
    expect(setCookies.some((c) => c.startsWith("sb-127-auth-token.0=chunk0"))).toBe(true);
    expect(setCookies.some((c) => c.includes("sb-kvydt-auth-token-code-verifier=verifier_secret_value"))).toBe(false);
    mockRequestCookies.clear();
  });
});
