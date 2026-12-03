import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";

// Load .env.local cleanly when running vitest standalone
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
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
});

const cookieStoreMap = vi.hoisted(() => new Map<string, string>());
const redirectCalls = vi.hoisted(() => [] as string[]);

vi.mock("server-only", () => ({}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    redirectCalls.push(url);
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    getAll: () => Array.from(cookieStoreMap.entries()).map(([name, value]) => ({ name, value })),
    get: (name: string) => {
      const value = cookieStoreMap.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (!value || options?.maxAge === 0) {
        cookieStoreMap.delete(name);
      } else {
        cookieStoreMap.set(name, value);
      }
    },
    delete: (name: string) => {
      cookieStoreMap.delete(name);
    },
  })),
  headers: async () => new Headers(),
}));

import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { requireShopMembership } from "@/lib/auth/guards";
import {
  registerCustomerAction,
  signInForInvitationAction,
  signInWithPortalAction,
  signOutAction,
} from "@/actions/auth";
import {
  startJewellerOnboardingAction,
  getShopOnboardingWorkspaceAction,
  uploadShopKycDocumentAction,
} from "@/actions/onboarding";
import { createProductAction, listShopProductsAction, uploadProductImageAction } from "@/actions/catalogue";
import { listShopEnquiriesAction } from "@/actions/enquiries";
import { getSellerProductPricingAction } from "@/actions/pricing";
import { issueQuotationAction } from "@/actions/quotations";
import { getSellerShopWorkspaceAction, updateShopProfileAction } from "@/actions/shops";
import { createShopBranchAction, getShopBranchesWorkspaceAction } from "@/actions/branches";
import {
  acceptTeamInvitationAction,
  cancelTeamInvitationAction,
  changeTeamMemberRoleAction,
  createTeamInvitationAction,
  getShopTeamWorkspaceAction,
  resendTeamInvitationAction,
  revokeTeamMembershipAction,
} from "@/actions/team";
import { hashInvitationToken } from "@/lib/team/tokens";
import { setInvitationDeliveryTransport } from "@/lib/team/invite-delivery";
import { resetTeamRateLimitersForTests } from "@/lib/team/rate-limit";
import { GET as kycRouteGet } from "@/app/api/kyc/[...path]/route";
import { GET as mediaRouteGet } from "@/app/api/media/[...path]/route";

const hasLiveEnv = Boolean(
  process.env.DATABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
);
const describeLive = hasLiveEnv ? describe : describe.skip;

const TINY_PNG_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

const MINIMAL_PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n",
  "utf8"
);

describeLive("Module 04D E2E: Multi-Staff Access Control & Shop RBAC Management", () => {
  const runTag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const testPassword = "Aurivon!TeamRBAC#2026";

  const ownerAEmail = `tm.owner_a.${runTag}@example.com`;
  const ownerBEmail = `tm.owner_b.${runTag}@example.com`;
  const staff1Email = `tm.staff1.${runTag}@example.com`;
  const staff2Email = `tm.staff2.${runTag}@example.com`;
  const wrongEmail = `tm.wrong.${runTag}@example.com`;
  const customerEmail = `tm.customer.${runTag}@example.com`;
  const raceEmail = `tm.race.${runTag}@example.com`;

  let ownerAUserId = "";
  let ownerBUserId = "";
  let staff1UserId = "";
  let staff2UserId = "";
  let wrongUserId = "";
  let customerUserId = "";
  let raceUserId = "";

  let shopAId = "";
  let shopBId = "";
  let draftProductId = "";
  let draftImagePath = "";
  let kycObjectPath = "";

  const capturedInvites: Array<{
    invitationId: string;
    invitedEmail: string;
    rawToken: string;
    acceptUrl: string;
  }> = [];

  async function createAuthUser(email: string, name: string): Promise<string> {
    const supabaseAdmin = createAdminClient();
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: testPassword,
      email_confirm: true,
      user_metadata: { display_name: name },
    });
    if (error || !data.user) {
      throw new Error(`Failed creating test auth user (${email}): ${error?.message}`);
    }
    await db.profile.upsert({
      where: { id: data.user.id },
      update: { displayName: name, email: email.toLowerCase(), accountStatus: "active" },
      create: { id: data.user.id, displayName: name, email: email.toLowerCase(), accountStatus: "active" },
    });
    return data.user.id;
  }

  async function signInClean(email: string, mode: "seller" | "customer" | "invite") {
    await signOutAction();
    cookieStoreMap.clear();
    if (mode === "invite") {
      const res = await signInForInvitationAction({ email, password: testPassword });
      expect(res.success).toBe(true);
      return;
    }
    const res = await signInWithPortalAction({ email, password: testPassword, portal: mode });
    expect(res.success).toBe(true);
  }

  beforeAll(async () => {
    resetTeamRateLimitersForTests();

    staff1UserId = await createAuthUser(staff1Email, "Rohan Artificer (Staff 1)");
    staff2UserId = await createAuthUser(staff2Email, "Priya Manager (Staff 2)");
    wrongUserId = await createAuthUser(wrongEmail, "Unrelated Account");
    raceUserId = await createAuthUser(raceEmail, "Concurrent Accepter");

    // Register Shop A (Owner A)
    const regA = await startJewellerOnboardingAction({
      ownerName: "Owner A",
      email: ownerAEmail,
      phone: "+919822000101",
      shopName: `Aurivon Team Shop A ${runTag}`,
      locality: "Dharampeth, Nagpur",
      password: testPassword,
      submitImmediately: false,
    });
    if (!regA.success) {
      throw new Error(`Shop A bootstrap failed: ${regA.error.message}`);
    }
    shopAId = regA.data.shopId;
    const ownerAMem = await db.shopMembership.findFirst({
      where: { shopId: shopAId, role: "owner" },
      select: { userId: true },
    });
    ownerAUserId = ownerAMem!.userId;

    // Upload a private KYC document & a draft product with private image in Shop A for revocation tests
    const kycFd = new FormData();
    kycFd.set("documentType", "gst_certificate");
    kycFd.set("documentTitle", "GST Certificate");
    kycFd.set(
      "file",
      new File([MINIMAL_PDF_BYTES], "gst-cert.pdf", { type: "application/pdf" })
    );
    const kycUpload = await uploadShopKycDocumentAction(shopAId, kycFd);
    expect(kycUpload.success).toBe(true);
    if (kycUpload.success) {
      kycObjectPath = kycUpload.data.retrievalPath.replace(/^\/api\/kyc\//, "");
    }

    const draftProdRes = await createProductAction(shopAId, {
      title: `Private Draft Necklace ${runTag}`,
      status: "draft",
      grossWeight: 22.5,
    });
    expect(draftProdRes.success).toBe(true);
    if (draftProdRes.success) {
      draftProductId = draftProdRes.data.id;
      const imgFd = new FormData();
      imgFd.set("file", new File([TINY_PNG_BYTES], "draft.png", { type: "image/png" }));
      imgFd.set("isPrimary", "true");
      const imgRes = await uploadProductImageAction(shopAId, draftProductId, imgFd);
      expect(imgRes.success).toBe(true);
      if (imgRes.success) {
        draftImagePath = imgRes.data.storagePath.replace(/^\/api\/media\//, "");
      }
    }

    // Register unrelated Shop B (Owner B)
    await signOutAction();
    cookieStoreMap.clear();
    const regB = await startJewellerOnboardingAction({
      ownerName: "Owner B",
      email: ownerBEmail,
      phone: "+919822000202",
      shopName: `Aurivon Team Shop B ${runTag}`,
      locality: "Itwari, Nagpur",
      password: testPassword,
      submitImmediately: false,
    });
    if (!regB.success) {
      throw new Error(`Shop B bootstrap failed: ${regB.error.message}`);
    }
    shopBId = regB.data.shopId;
    const ownerBMem = await db.shopMembership.findFirst({
      where: { shopId: shopBId, role: "owner" },
      select: { userId: true },
    });
    ownerBUserId = ownerBMem!.userId;

    // Give staff1 active membership in unrelated Shop B (to test Shop A revocation leaves Shop B intact)
    await db.shopMembership.create({
      data: {
        shopId: shopBId,
        userId: staff1UserId,
        role: "staff",
        status: "active",
      },
    });

    // Register Customer user
    await signOutAction();
    cookieStoreMap.clear();
    const custRes = await registerCustomerAction({
      name: "Customer Account",
      email: customerEmail,
      phone: "+919811000303",
      password: testPassword,
    });
    expect(custRes.success).toBe(true);
    const custProf = await db.profile.findFirst({ where: { email: customerEmail } });
    customerUserId = custProf!.id;
  });

  afterAll(async () => {
    setInvitationDeliveryTransport(null);
    const supabaseAdmin = createAdminClient();

    try {
      if (draftImagePath) {
        await supabaseAdmin.storage.from("product-images").remove([draftImagePath]).catch(() => {});
      }
      if (kycObjectPath) {
        await supabaseAdmin.storage
          .from("private-kyc-documents")
          .remove([kycObjectPath])
          .catch(() => {});
      }

      const shopIds = [shopAId, shopBId].filter(Boolean);
      if (shopIds.length > 0) {
        await db.shop.updateMany({
          where: { id: { in: shopIds } },
          data: { sellingStatus: "suspended", verificationStatus: "rejected" },
        });
      }

      const userIds = [
        ownerAUserId,
        ownerBUserId,
        staff1UserId,
        staff2UserId,
        wrongUserId,
        customerUserId,
        raceUserId,
      ].filter(Boolean);

      if (userIds.length > 0) {
        await db.profile.updateMany({
          where: { id: { in: userIds } },
          data: { accountStatus: "suspended" },
        });
        for (const uid of userIds) {
          await supabaseAdmin.auth.admin.deleteUser(uid).catch(() => {});
        }
      }
    } catch {
      // ignore cleanup failures
    }
  });

  it("1. Owner creates cryptographic invitation with SHA-256 hash storage, zero token leaks, and honest delivery reporting", async () => {
    await signInClean(ownerAEmail, "seller");

    const logInfoSpy = vi.spyOn(logger, "info");
    const logWarnSpy = vi.spyOn(logger, "warn");
    const logErrorSpy = vi.spyOn(logger, "error");

    // Step A: Default unconfigured environment reports provider_unavailable cleanly (never fakes sent)
    setInvitationDeliveryTransport(null);
    const unconfiguredInviteRes = await createTeamInvitationAction(shopAId, {
      email: staff2Email,
      role: "MANAGER",
    });

    expect(unconfiguredInviteRes.success).toBe(true);
    if (!unconfiguredInviteRes.success) return;
    expect(unconfiguredInviteRes.data.delivery.status).toBe("provider_unavailable");
    expect(unconfiguredInviteRes.data.invitation.status).toBe("PENDING");
    expect(unconfiguredInviteRes.data.invitation.role).toBe("MANAGER");
    expect(unconfiguredInviteRes.data.invitation.deliveryStatus).toBe("provider_unavailable");

    // Trying to invite duplicate pending email fails with CONFLICT
    const dupPending = await createTeamInvitationAction(shopAId, {
      email: ` ${staff2Email.toUpperCase()} `,
      role: "STAFF",
    });
    expect(dupPending.success).toBe(false);
    if (!dupPending.success) {
      expect(dupPending.error.code).toBe("CONFLICT");
    }

    // Inviting OWNER role is strictly forbidden/invalid
    const ownerInviteAttempt = await createTeamInvitationAction(shopAId, {
      email: "attempt.owner@example.com",
      role: "OWNER",
    });
    expect(ownerInviteAttempt.success).toBe(false);
    if (!ownerInviteAttempt.success) {
      expect(ownerInviteAttempt.error.code).toBe("VALIDATION_FAILED");
    }

    // Step B: Capture token emitted to mailer transport (still NEVER returned in response or logs)
    setInvitationDeliveryTransport(async (payload) => {
      capturedInvites.push({
        invitationId: payload.invitationId,
        invitedEmail: payload.invitedEmail,
        rawToken: payload.rawToken,
        acceptUrl: payload.acceptUrl,
      });
      return {
        status: "sent",
        provider: "test_capture_transport",
        attemptedAt: new Date().toISOString(),
        message: "Captured via test transport.",
      };
    });

    const staff1InviteRes = await createTeamInvitationAction(shopAId, {
      email: staff1Email,
      role: "STAFF",
    });

    expect(staff1InviteRes.success).toBe(true);
    if (!staff1InviteRes.success) return;

    const capturedStaff1 = capturedInvites.find((c) => c.invitedEmail === staff1Email);
    expect(capturedStaff1).toBeTruthy();
    const rawTokenStaff1 = capturedStaff1!.rawToken;
    expect(rawTokenStaff1.length).toBeGreaterThanOrEqual(42);

    // Response JSON & Workspace list MUST NOT contain raw token or hash
    expect(JSON.stringify(staff1InviteRes)).not.toContain(rawTokenStaff1);

    const workspaceRes = await getShopTeamWorkspaceAction(shopAId);
    expect(workspaceRes.success).toBe(true);
    if (workspaceRes.success) {
      expect(JSON.stringify(workspaceRes.data)).not.toContain(rawTokenStaff1);
      expect(JSON.stringify(workspaceRes.data)).not.toContain(hashInvitationToken(rawTokenStaff1));
      expect(workspaceRes.data.canManageTeam).toBe(true);
      expect(workspaceRes.data.owner?.standardRole).toBe("OWNER");
      expect(workspaceRes.data.invitations.length).toBeGreaterThanOrEqual(2);
    }

    // DB row MUST store ONLY SHA-256 hash, NEVER raw token
    const dbInvRow = await db.shopInvitation.findUnique({
      where: { id: staff1InviteRes.data.invitation.id },
    });
    expect(dbInvRow).toBeTruthy();
    expect(dbInvRow?.tokenHash).toBe(hashInvitationToken(rawTokenStaff1));
    expect(dbInvRow?.tokenHash).not.toBe(rawTokenStaff1);

    // Audit log & structured logger MUST NOT contain raw token
    const auditRows = await db.auditLog.findMany({
      where: { shopId: shopAId, entityId: staff1InviteRes.data.invitation.id },
    });
    expect(auditRows.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(auditRows)).not.toContain(rawTokenStaff1);

    const allLoggedText = [...logInfoSpy.mock.calls, ...logWarnSpy.mock.calls, ...logErrorSpy.mock.calls]
      .map((c) => JSON.stringify(c))
      .join("\n");
    expect(allLoggedText).not.toContain(rawTokenStaff1);

    logInfoSpy.mockRestore();
    logWarnSpy.mockRestore();
    logErrorSpy.mockRestore();
  });

  it("2. Rejects expired invitations, revoked invitations, wrong authenticated emails, and rotated old tokens", async () => {
    const capturedStaff1 = capturedInvites.find((c) => c.invitedEmail === staff1Email)!;
    const rawTokenOriginal = capturedStaff1.rawToken;

    // a) Wrong authenticated email CANNOT accept valid pending token
    await signInClean(wrongEmail, "invite");
    const wrongEmailAccept = await acceptTeamInvitationAction(rawTokenOriginal);
    expect(wrongEmailAccept.success).toBe(false);
    if (!wrongEmailAccept.success) {
      expect(wrongEmailAccept.error.code).toBe("FORBIDDEN");
    }

    // Verify still pending and membership NOT created
    const invStillPending = await db.shopInvitation.findUnique({
      where: { id: capturedStaff1.invitationId },
    });
    expect(invStillPending?.status).toBe("pending");

    // b) Revoked / cancelled invitation CANNOT be accepted
    await signInClean(ownerAEmail, "seller");
    const cancelRes = await cancelTeamInvitationAction(shopAId, capturedStaff1.invitationId);
    expect(cancelRes.success).toBe(true);
    if (cancelRes.success) {
      expect(cancelRes.data.status).toBe("REVOKED");
    }

    await signInClean(staff1Email, "seller");
    const cancelledAccept = await acceptTeamInvitationAction(rawTokenOriginal);
    expect(cancelledAccept.success).toBe(false);
    if (!cancelledAccept.success) {
      expect(cancelledAccept.error.code).toBe("CONFLICT");
    }

    // c) Re-issue invitation for staff1 -> force expire in DB -> expired token CANNOT be accepted
    await signInClean(ownerAEmail, "seller");
    capturedInvites.length = 0;
    const reInviteRes = await createTeamInvitationAction(shopAId, {
      email: staff1Email,
      role: "STAFF",
    });
    expect(reInviteRes.success).toBe(true);
    if (!reInviteRes.success) return;

    const expiredToken = capturedInvites[0].rawToken;
    const expiredInvId = reInviteRes.data.invitation.id;
    await db.shopInvitation.update({
      where: { id: expiredInvId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await signInClean(staff1Email, "seller");
    const expiredAcceptRes = await acceptTeamInvitationAction(expiredToken);
    expect(expiredAcceptRes.success).toBe(false);
    if (!expiredAcceptRes.success) {
      expect(expiredAcceptRes.error.code).toBe("CONFLICT");
      expect(expiredAcceptRes.error.message).toMatch(/expired/i);
    }

    const dbExpiredRow = await db.shopInvitation.findUnique({ where: { id: expiredInvId } });
    expect(dbExpiredRow?.status).toBe("expired");

    // d) Resend cooldown & token rotation: immediate resend hits cooldown; after cooldown,
    // resending rotates token_hash and immediately invalidates any prior raw token
    await signInClean(ownerAEmail, "seller");
    capturedInvites.length = 0;
    const staff2Ws = await getShopTeamWorkspaceAction(shopAId);
    expect(staff2Ws.success).toBe(true);
    const staff2Invite = staff2Ws.success
      ? staff2Ws.data.invitations.find((i) => i.invitedEmail === staff2Email && i.status === "PENDING")
      : null;
    expect(staff2Invite).toBeTruthy();

    const cooldownBlocked = await resendTeamInvitationAction(shopAId, staff2Invite!.id);
    expect(cooldownBlocked.success).toBe(false);
    if (!cooldownBlocked.success) {
      expect(cooldownBlocked.error.code).toBe("RATE_LIMITED");
    }

    const baseNow = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(baseNow + 35_000));
      const hashBeforeFirstResend = (await db.shopInvitation.findUnique({
        where: { id: staff2Invite!.id },
      }))!.tokenHash;

      const firstResendRes = await resendTeamInvitationAction(shopAId, staff2Invite!.id);
      expect(firstResendRes.success).toBe(true);
      const tokenBeforeRotation = capturedInvites[0].rawToken;
      const hashAfterFirstResend = (await db.shopInvitation.findUnique({
        where: { id: staff2Invite!.id },
      }))!.tokenHash;
      expect(hashAfterFirstResend).not.toBe(hashBeforeFirstResend);
      expect(hashAfterFirstResend).toBe(hashInvitationToken(tokenBeforeRotation));

      // Second resend rotates token hash again, invalidating `tokenBeforeRotation`
      capturedInvites.length = 0;
      vi.setSystemTime(new Date(baseNow + 70_000));
      const secondResendRes = await resendTeamInvitationAction(shopAId, staff2Invite!.id);
      expect(secondResendRes.success).toBe(true);
      const staff2RotatedToken = capturedInvites[0].rawToken;
      const nextHash = (await db.shopInvitation.findUnique({
        where: { id: staff2Invite!.id },
      }))!.tokenHash;
      expect(nextHash).not.toBe(hashAfterFirstResend);
      expect(nextHash).toBe(hashInvitationToken(staff2RotatedToken));

      // Verify rotated old token CANNOT be accepted
      await signInClean(staff2Email, "invite");
      const staleRotatedAttempt = await acceptTeamInvitationAction(tokenBeforeRotation);
      expect(staleRotatedAttempt.success).toBe(false);
      if (!staleRotatedAttempt.success) {
        expect(staleRotatedAttempt.error.code).toBe("VALIDATION_FAILED");
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("3. Valid invitee accepts invitation atomically & Decision 08 least-privilege permissions apply cleanly", async () => {
    // Staff 2 (0 pre-existing shops!) signs in via invite flow & accepts MANAGER invite
    const rotatedStaff2Token = capturedInvites.find((c) => c.invitedEmail === staff2Email)!.rawToken;
    await signInClean(staff2Email, "invite");

    const acceptMgrRes = await acceptTeamInvitationAction(rotatedStaff2Token);
    expect(acceptMgrRes.success).toBe(true);
    if (!acceptMgrRes.success) return;
    expect(acceptMgrRes.data.shopId).toBe(shopAId);
    expect(acceptMgrRes.data.assignedRole).toBe("MANAGER");

    // Replaying accepted token fails cleanly
    const replayRes = await acceptTeamInvitationAction(rotatedStaff2Token);
    expect(replayRes.success).toBe(false);
    if (!replayRes.success) {
      expect(replayRes.error.code).toBe("CONFLICT");
    }

    // Staff 2 (now active MANAGER) verifies Decision 08 fail-closed boundaries:
    // Allowed: read workspace, read products (WITHOUT internal sellerPricing!), read branches
    const mgrTeamWs = await getShopTeamWorkspaceAction(shopAId);
    expect(mgrTeamWs.success).toBe(true);
    if (mgrTeamWs.success) {
      expect(mgrTeamWs.data.canManageTeam).toBe(false);
      // Non-owners MUST NOT see invitation records
      expect(mgrTeamWs.data.invitations).toEqual([]);
      expect(mgrTeamWs.data.currentUserRole).toBe("MANAGER");
    }

    const mgrProducts = await listShopProductsAction(shopAId);
    expect(mgrProducts.success).toBe(true);
    if (mgrProducts.success && mgrProducts.data.products.length > 0) {
      expect(mgrProducts.data.products[0].sellerPricing).toBeUndefined();
    }

    const mgrBranches = await getShopBranchesWorkspaceAction(shopAId);
    expect(mgrBranches.success).toBe(true);
    if (mgrBranches.success) {
      expect(mgrBranches.data.canManageBranches).toBe(false);
    }

    // Blocked by default under Decision 08 Open:
    // Cannot invite/manage team, write products, read PII enquiries, access pricing, issue quotations, read KYC, edit profile, or create branches
    const mgrInviteAttempt = await createTeamInvitationAction(shopAId, {
      email: "escalate@example.com",
      role: "STAFF",
    });
    expect(mgrInviteAttempt.success).toBe(false);
    if (!mgrInviteAttempt.success) expect(mgrInviteAttempt.error.code).toBe("FORBIDDEN");

    const mgrProdCreate = await createProductAction(shopAId, {
      title: "Unauthorized Manager Product",
      status: "draft",
    });
    expect(mgrProdCreate.success).toBe(false);
    if (!mgrProdCreate.success) expect(mgrProdCreate.error.code).toBe("FORBIDDEN");

    const mgrEnqRead = await listShopEnquiriesAction(shopAId);
    expect(mgrEnqRead.success).toBe(false);
    if (!mgrEnqRead.success) expect(mgrEnqRead.error.code).toBe("FORBIDDEN");

    const mgrPricingRead = await getSellerProductPricingAction(shopAId, draftProductId);
    expect(mgrPricingRead.success).toBe(false);
    if (!mgrPricingRead.success) expect(mgrPricingRead.error.code).toBe("FORBIDDEN");

    const mgrQuoteIssue = await issueQuotationAction(shopAId, {});
    expect(mgrQuoteIssue.success).toBe(false);
    if (!mgrQuoteIssue.success) expect(mgrQuoteIssue.error.code).toBe("FORBIDDEN");

    const mgrKycRead = await getShopOnboardingWorkspaceAction(shopAId);
    expect(mgrKycRead.success).toBe(false);
    if (!mgrKycRead.success) expect(mgrKycRead.error.code).toBe("FORBIDDEN");

    const mgrProfileEdit = await updateShopProfileAction(shopAId, {
      displayName: "Tampered Name",
    });
    expect(mgrProfileEdit.success).toBe(false);
    if (!mgrProfileEdit.success) expect(mgrProfileEdit.error.code).toBe("FORBIDDEN");

    const mgrBranchCreate = await createShopBranchAction(shopAId, {
      name: "Unauthorized Manager Branch",
      address: "100 Test St",
      locality: "Sadar",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440001",
      contactPhone: "+919822112233",
    });
    expect(mgrBranchCreate.success).toBe(false);
    if (!mgrBranchCreate.success) expect(mgrBranchCreate.error.code).toBe("FORBIDDEN");
  });

  it("4. Enforces owner-only role changes, self/owner protection (actions + PostgreSQL trigger), and cross-shop boundaries", async () => {
    // Owner A invites Staff 1 cleanly and Staff 1 accepts
    await signInClean(ownerAEmail, "seller");
    capturedInvites.length = 0;
    const invRes = await createTeamInvitationAction(shopAId, {
      email: staff1Email,
      role: "STAFF",
    });
    expect(invRes.success).toBe(true);
    const staff1Token = capturedInvites[0].rawToken;

    await signInClean(staff1Email, "seller");
    const accRes = await acceptTeamInvitationAction(staff1Token);
    expect(accRes.success).toBe(true);
    if (!accRes.success) return;
    const staff1MembershipId = accRes.data.membershipId;

    // Staff 1 (non-owner) cannot change roles, revoke anyone, or view invitations via direct SQL
    const staffSelfPromote = await changeTeamMemberRoleAction(shopAId, staff1MembershipId, {
      role: "MANAGER",
    });
    expect(staffSelfPromote.success).toBe(false);
    if (!staffSelfPromote.success) expect(staffSelfPromote.error.code).toBe("FORBIDDEN");

    // Cross-shop Owner B cannot read or mutate Shop A team
    await signInClean(ownerBEmail, "seller");
    const crossRead = await getShopTeamWorkspaceAction(shopAId);
    expect(crossRead.success).toBe(false);
    if (!crossRead.success) expect(crossRead.error.code).toBe("CROSS_TENANT_VIOLATION");

    const crossChange = await changeTeamMemberRoleAction(shopAId, staff1MembershipId, {
      role: "MANAGER",
    });
    expect(crossChange.success).toBe(false);
    if (!crossChange.success) expect(crossChange.error.code).toBe("CROSS_TENANT_VIOLATION");

    const wrongShopIdMismatch = await changeTeamMemberRoleAction(shopBId, staff1MembershipId, {
      role: "MANAGER",
    });
    expect(wrongShopIdMismatch.success).toBe(false);
    if (!wrongShopIdMismatch.success) expect(wrongShopIdMismatch.error.code).toBe("NOT_FOUND");

    // Customer cannot read team
    await signInClean(customerEmail, "customer");
    const custRead = await getShopTeamWorkspaceAction(shopAId);
    expect(custRead.success).toBe(false);
    if (!custRead.success) expect(custRead.error.code).toBe("CROSS_TENANT_VIOLATION");

    // Owner A changes Staff 1 role STAFF -> MANAGER -> STAFF cleanly
    await signInClean(ownerAEmail, "seller");
    const toManager = await changeTeamMemberRoleAction(shopAId, staff1MembershipId, {
      role: "MANAGER",
    });
    expect(toManager.success).toBe(true);
    if (toManager.success) expect(toManager.data.standardRole).toBe("MANAGER");

    const promoteOwnerRejected = await changeTeamMemberRoleAction(shopAId, staff1MembershipId, {
      role: "OWNER",
    });
    expect(promoteOwnerRejected.success).toBe(false);
    if (!promoteOwnerRejected.success) {
      expect(promoteOwnerRejected.error.code).toBe("VALIDATION_FAILED");
    }

    const backToStaff = await changeTeamMemberRoleAction(shopAId, staff1MembershipId, {
      role: "STAFF",
    });
    expect(backToStaff.success).toBe(true);
    if (backToStaff.success) expect(backToStaff.data.standardRole).toBe("STAFF");

    // Owner A CANNOT revoke or demote Owner A
    const ownerMem = await db.shopMembership.findFirst({
      where: { shopId: shopAId, userId: ownerAUserId },
    });
    const selfRoleChange = await changeTeamMemberRoleAction(shopAId, ownerMem!.id, {
      role: "MANAGER",
    });
    expect(selfRoleChange.success).toBe(false);
    if (!selfRoleChange.success) expect(selfRoleChange.error.code).toBe("FORBIDDEN");

    const selfRevoke = await revokeTeamMembershipAction(shopAId, ownerMem!.id);
    expect(selfRevoke.success).toBe(false);
    if (!selfRevoke.success) expect(selfRevoke.error.code).toBe("FORBIDDEN");

    // PostgreSQL trigger ALSO blocks direct SQL demotion or revocation of last active owner!
    await expect(
      db.$executeRawUnsafe(
        `UPDATE public.shop_memberships SET role = 'staff' WHERE id = '${ownerMem!.id}';`
      )
    ).rejects.toThrow(/last active owner/i);

    await expect(
      db.$executeRawUnsafe(
        `UPDATE public.shop_memberships SET status = 'revoked' WHERE id = '${ownerMem!.id}';`
      )
    ).rejects.toThrow(/last active owner/i);
  });

  it("5. Immediately revokes Shop A access across Guards, Actions, Media/KYC APIs & PostgreSQL RLS while preserving Shop B", async () => {
    // Grant Staff 1 explicit `shop.kyc.read` in Shop A to verify explicit permission cleanup & API revocation
    const kycReadPerm = await db.shopPermission.findUnique({ where: { code: "shop.kyc.read" } });
    const staff1MemA = await db.shopMembership.findUnique({
      where: { shopId_userId: { shopId: shopAId, userId: staff1UserId } },
    });
    expect(staff1MemA).toBeTruthy();

    await db.shopMembershipPermission.upsert({
      where: {
        membershipId_permissionId: {
          membershipId: staff1MemA!.id,
          permissionId: kycReadPerm!.id,
        },
      },
      update: {},
      create: {
        membershipId: staff1MemA!.id,
        permissionId: kycReadPerm!.id,
        grantedBy: ownerAUserId,
      },
    });

    // BEFORE REVOCATION: Staff 1 can access Shop A draft media, private KYC, Shop A team, and Shop B
    await signInClean(staff1Email, "seller");

    await expect(requireShopMembership(shopAId)).resolves.toBeTruthy();
    await expect(requireShopMembership(shopBId)).resolves.toBeTruthy();

    const preMediaRes = await mediaRouteGet(
      new NextRequest(`http://localhost:3000/api/media/${draftImagePath}`),
      { params: Promise.resolve({ path: draftImagePath.split("/") }) }
    );
    expect(preMediaRes.status).toBe(200);

    const preKycRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${kycObjectPath}`),
      { params: Promise.resolve({ path: kycObjectPath.split("/") }) }
    );
    expect(preKycRes.status).toBe(200);

    // Owner A immediately revokes Staff 1 from Shop A
    await signInClean(ownerAEmail, "seller");
    const revokeRes = await revokeTeamMembershipAction(shopAId, staff1MemA!.id, {
      reason: "Staff transition — test immediate revocation",
    });
    expect(revokeRes.success).toBe(true);
    if (!revokeRes.success) return;
    expect(revokeRes.data.status).toBe("revoked");

    // Verify explicit `shop_membership_permissions` wiped cleanly
    const stalePerms = await db.shopMembershipPermission.findMany({
      where: { membershipId: staff1MemA!.id },
    });
    expect(stalePerms).toHaveLength(0);

    // IMMEDIATELY AFTER REVOCATION (without re-login or token refresh needed!):
    await signInClean(staff1Email, "seller");

    // 1) Guard immediately denies Shop A, while Shop B still passes
    redirectCalls.length = 0;
    await expect(requireShopMembership(shopAId, "/seller/dashboard")).rejects.toThrow(
      /NEXT_REDIRECT:\/seller\/login\?error=unauthorized_shop/
    );
    await expect(requireShopMembership(shopBId, "/seller/dashboard")).resolves.toBeTruthy();

    // 2) All Shop A Server Actions fail closed cleanly, while Shop B remains fully accessible
    const postTeamA = await getShopTeamWorkspaceAction(shopAId);
    expect(postTeamA.success).toBe(false);
    if (!postTeamA.success) expect(postTeamA.error.code).toBe("CROSS_TENANT_VIOLATION");

    const postProductsA = await listShopProductsAction(shopAId);
    expect(postProductsA.success).toBe(false);
    if (!postProductsA.success) expect(postProductsA.error.code).toBe("CROSS_TENANT_VIOLATION");

    const postShopWsA = await getSellerShopWorkspaceAction(shopAId);
    expect(postShopWsA.success).toBe(false);
    if (!postShopWsA.success) expect(postShopWsA.error.code).toBe("CROSS_TENANT_VIOLATION");

    const postTeamB = await getShopTeamWorkspaceAction(shopBId);
    expect(postTeamB.success).toBe(true);

    // 3) API Route Handlers `/api/media` (draft) and `/api/kyc` immediately return 403
    const postMediaRes = await mediaRouteGet(
      new NextRequest(`http://localhost:3000/api/media/${draftImagePath}`),
      { params: Promise.resolve({ path: draftImagePath.split("/") }) }
    );
    expect(postMediaRes.status).toBe(403);

    const postKycRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${kycObjectPath}`),
      { params: Promise.resolve({ path: kycObjectPath.split("/") }) }
    );
    expect(postKycRes.status).toBe(403);

    // 4) Direct PostgreSQL RLS helper functions & SELECT policies immediately deny Shop A while preserving Shop B
    const rlsCheck = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claim.sub', '${staff1UserId}', true);`
      );
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${staff1UserId}","role":"authenticated"}', true);`
      );

      const flags = await tx.$queryRawUnsafe<
        Array<{ mem_a: boolean; kyc_a: boolean; mem_b: boolean }>
      >(
        `SELECT
          public.is_shop_member('${shopAId}'::uuid) AS mem_a,
          public.has_shop_permission('${shopAId}'::uuid, 'shop.kyc.read') AS kyc_a,
          public.is_shop_member('${shopBId}'::uuid) AS mem_b;`
      );
      const memRowsA = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.shop_memberships WHERE shop_id = '${shopAId}';`
      );
      const prodRowsA = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.products WHERE shop_id = '${shopAId}';`
      );
      const invRowsA = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.shop_invitations WHERE shop_id = '${shopAId}';`
      );
      const memRowsB = await tx.$queryRawUnsafe<Array<{ id: string; user_id: string }>>(
        `SELECT id, user_id FROM public.shop_memberships WHERE shop_id = '${shopBId}';`
      );

      return { flags: flags[0], memRowsA, prodRowsA, invRowsA, memRowsB };
    });

    expect(rlsCheck.flags.mem_a).toBe(false);
    expect(rlsCheck.flags.kyc_a).toBe(false);
    expect(rlsCheck.flags.mem_b).toBe(true);
    expect(rlsCheck.memRowsA).toHaveLength(0);
    expect(rlsCheck.prodRowsA).toHaveLength(0);
    expect(rlsCheck.invRowsA).toHaveLength(0);
    expect(rlsCheck.memRowsB.some((m) => m.user_id === staff1UserId)).toBe(true);

    // 4b) Active non-owner MANAGER (staff2) CANNOT read `shop_invitations` via direct PostgreSQL RLS
    const staff2RlsInv = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claim.sub', '${staff2UserId}', true);`
      );
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${staff2UserId}","role":"authenticated"}', true);`
      );
      return tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.shop_invitations WHERE shop_id = '${shopAId}';`
      );
    });
    expect(staff2RlsInv).toHaveLength(0);

    // 5) Direct SQL mutations on `shop_memberships`, `shop_invitations`, `shop_membership_permissions` blocked for authenticated & anon
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
        await tx.$executeRawUnsafe(
          `UPDATE public.shop_memberships SET role = 'owner' WHERE id = '${staff1MemA!.id}';`
        );
      })
    ).rejects.toThrow(/permission denied/i);

    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
        await tx.$executeRawUnsafe("DELETE FROM public.shop_invitations;");
      })
    ).rejects.toThrow(/permission denied/i);

    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE anon;");
        await tx.$executeRawUnsafe("SELECT id FROM public.shop_invitations LIMIT 1;");
      })
    ).rejects.toThrow(/permission denied/i);

    // 6) Staff 1 can be cleanly re-invited and reactivated on existing `(shop_id, user_id)` without duplicate conflict
    await signInClean(ownerAEmail, "seller");
    capturedInvites.length = 0;
    const reInvite = await createTeamInvitationAction(shopAId, {
      email: staff1Email,
      role: "MANAGER",
    });
    expect(reInvite.success).toBe(true);
    const reactivateToken = capturedInvites[0].rawToken;

    await signInClean(staff1Email, "seller");
    const reactivateRes = await acceptTeamInvitationAction(reactivateToken);
    expect(reactivateRes.success).toBe(true);
    if (reactivateRes.success) {
      expect(reactivateRes.data.membershipId).toBe(staff1MemA!.id);
      expect(reactivateRes.data.assignedRole).toBe("MANAGER");
    }
  });

  it("6. Prevents duplicate active memberships on concurrent Promise.all acceptance and verifies full immutable audit trail", async () => {
    await signInClean(ownerAEmail, "seller");
    capturedInvites.length = 0;

    const raceInvRes = await createTeamInvitationAction(shopAId, {
      email: raceEmail,
      role: "STAFF",
    });
    expect(raceInvRes.success).toBe(true);
    const raceToken = capturedInvites[0].rawToken;

    // Concurrent race test: both calls run under the invited user's session concurrently
    await signInClean(raceEmail, "invite");
    const [res1, res2] = await Promise.all([
      acceptTeamInvitationAction(raceToken),
      acceptTeamInvitationAction(raceToken),
    ]);

    const successes = [res1, res2].filter((r) => r.success);
    const failures = [res1, res2].filter((r) => !r.success);

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    if (!failures[0].success) {
      expect(failures[0].error.code).toBe("CONFLICT");
    }

    const raceMemberships = await db.shopMembership.findMany({
      where: { shopId: shopAId, userId: raceUserId },
    });
    expect(raceMemberships).toHaveLength(1);
    expect(raceMemberships[0].status).toBe("active");

    // Verify full audit log coverage & zero raw token leakage across all events
    const teamAudits = await db.auditLog.findMany({
      where: {
        shopId: shopAId,
        action: { startsWith: "team." },
      },
      select: { action: true, beforeState: true, afterState: true },
    });
    const actionSet = new Set(teamAudits.map((a) => a.action));
    expect(actionSet.has("team.invitation.create")).toBe(true);
    expect(actionSet.has("team.invitation.resend")).toBe(true);
    expect(actionSet.has("team.invitation.revoke")).toBe(true);
    expect(actionSet.has("team.invitation.accept")).toBe(true);
    expect(actionSet.has("team.member.role_change")).toBe(true);
    expect(actionSet.has("team.member.revoke")).toBe(true);

    expect(JSON.stringify(teamAudits)).not.toContain(raceToken);
  });
});
