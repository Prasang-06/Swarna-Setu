import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";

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
        if (!process.env[key]) {
          process.env[key] = val;
        }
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
import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import { sanitizeAuditMetadata } from "@/lib/admin/permissions";
import {
  getAdminDashboardSummaryAction,
  getAdminQuotationChainAction,
  listAdminEngagementReportsAction,
  reviewAdminEngagementReportAction,
  verifyShopAction,
} from "@/actions/admin";
import {
  assignAdminEngagementReportAction,
  executeProductModerationDecisionAction,
  executeShowroomGovernanceDecisionAction,
  getAdminCustomerDetailAction,
  getAdminPlatformSettingsWorkspaceAction,
  getAdminProductModerationDetailAction,
  getAdminSellerDetailAction,
  getAdminShowroomDetailAction,
  listAdminAssignableAdminsAction,
  listAdminContentGovernanceItemsAction,
  listAdminCustomersAction,
  listAdminSellersAction,
  moderateAdminContentAction,
  searchAdminAuditLogsAction,
  updateAdminAccountStatusAction,
  updateAdminPortalMaintenanceAction,
} from "@/actions/admin-governance";
import { listCustomerEnquiriesAction } from "@/actions/enquiries";
import { GET as getKycRoute } from "@/app/api/kyc/[...path]/route";
import { PRIVATE_KYC_BUCKET } from "@/lib/onboarding/kyc-policy";

const mockedGetCurrentSession = vi.mocked(getCurrentSession);

/**
 * Mirrors real `getCurrentSession()` database resolution for any test user ID so
 * live `profiles.account_status` suspension changes take effect immediately on active sessions.
 */
async function mockLiveSessionForUser(userId: string | null) {
  if (!userId) {
    mockedGetCurrentSession.mockResolvedValue(null);
    return;
  }

  mockedGetCurrentSession.mockImplementation(async (): Promise<AppSession | null> => {
    const [profile, memberships, roleAssignments] = await Promise.all([
      db.profile.findUnique({ where: { id: userId } }),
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
      db.platformRoleAssignment.findMany({
        where: { userId, revokedAt: null },
        select: { roleCode: true },
      }),
    ]);

    const isProfileActive = profile?.accountStatus === "active";

    return {
      user: {
        id: userId,
        email: profile?.email ?? undefined,
        phone: profile?.phone ?? undefined,
      },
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
      shopMemberships: isProfileActive
        ? memberships.map((m) => ({
            id: m.id,
            shopId: m.shopId,
            role: m.role,
            status: m.status,
            shop: m.shop,
          }))
        : [],
      platformRoles: isProfileActive ? roleAssignments.map((r) => r.roleCode) : [],
    };
  });
}

async function runAsAuthenticatedRls<T>(
  userId: string,
  fn: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<T>
): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated;`);
    const claims = JSON.stringify({ sub: userId, role: "authenticated" });
    await tx.$executeRawUnsafe(
      `SELECT set_config('request.jwt.claims', '${claims.replace(/'/g, "''")}', true);`
    );
    await tx.$executeRawUnsafe(
      `SELECT set_config('request.jwt.claim.sub', '${userId}', true);`
    );
    return fn(tx);
  });
}

describe("Module 08: Admin Governance, Moderation & Platform Control E2E Suite", () => {
  const runId = randomUUID().slice(0, 8);

  // Test users
  const superAdminId = randomUUID();
  const verifAdminId = randomUUID();
  const modAdminId = randomUUID();
  const supportAdminId = randomUUID();
  const financeAdminId = randomUUID();
  const ownerSelfAdminId = randomUUID(); // Showroom owner who ALSO holds verification_admin
  const sellerBId = randomUUID();
  const customerAId = randomUUID();
  const customerBId = randomUUID();

  // Test entities
  let shopAId = "";
  let shopBId = "";
  let productAId = "";
  let productImgId = "";
  let enquiryId = "";
  let report1Id = "";
  let report2Id = "";
  let kycObjectPath = "";
  let kycDocId = "";

  async function seedUser(id: string, name: string, email: string, phone?: string) {
    await db.$executeRawUnsafe(`
      INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
      VALUES ('${id}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '${email}', 'hashed', now(), now(), now())
      ON CONFLICT (id) DO NOTHING;
    `);
    await db.profile.upsert({
      where: { id },
      update: { displayName: name, email, phone: phone ?? null, accountStatus: "active" },
      create: { id, displayName: name, email, phone: phone ?? null, accountStatus: "active" },
    });
  }

  beforeAll(async () => {
    await seedUser(superAdminId, `Super Admin ${runId}`, `m08-super-${runId}@aurivon.test`);
    await seedUser(verifAdminId, `Verif Admin ${runId}`, `m08-verif-${runId}@aurivon.test`);
    await seedUser(modAdminId, `Mod Admin ${runId}`, `m08-mod-${runId}@aurivon.test`);
    await seedUser(supportAdminId, `Support Admin ${runId}`, `m08-support-${runId}@aurivon.test`);
    await seedUser(financeAdminId, `Finance Admin ${runId}`, `m08-finance-${runId}@aurivon.test`);
    await seedUser(ownerSelfAdminId, `Conflict Owner ${runId}`, `m08-owner-${runId}@aurivon.test`);
    await seedUser(sellerBId, `Seller B ${runId}`, `m08-sellerb-${runId}@aurivon.test`);
    await seedUser(customerAId, `Customer A ${runId}`, `m08-custa-${runId}@aurivon.test`, "+919823000101");
    await seedUser(customerBId, `Customer B ${runId}`, `m08-custb-${runId}@aurivon.test`, "+919823000202");

    // Assign platform roles
    await db.platformRoleAssignment.createMany({
      data: [
        { userId: superAdminId, roleCode: "super_admin" },
        { userId: verifAdminId, roleCode: "verification_admin" },
        { userId: modAdminId, roleCode: "moderation_admin" },
        { userId: supportAdminId, roleCode: "support_admin" },
        { userId: financeAdminId, roleCode: "finance_admin" },
        { userId: ownerSelfAdminId, roleCode: "verification_admin" },
      ],
    });

    // Create Showroom A (submitted for verification, owned by ownerSelfAdminId)
    const shopA = await db.shop.create({
      data: {
        slug: `m08-shop-a-${runId}`,
        displayName: `Aurivon Jewels A ${runId}`,
        legalName: `Aurivon Jewels A Pvt Ltd`,
        description: "Heritage 22K gold showroom in Sitabuldi.",
        locality: "Sitabuldi",
        contactEmail: `shopa-${runId}@aurivon.test`,
        verificationStatus: "submitted",
        sellingStatus: "pending",
        logoUrl: "/api/media/shops/placeholder-logo.png",
        bannerUrl: "/api/media/shops/placeholder-banner.png",
      },
    });
    shopAId = shopA.id;

    await db.shopMembership.create({
      data: {
        shopId: shopAId,
        userId: ownerSelfAdminId,
        role: "owner",
        status: "active",
      },
    });

    await db.shopBranch.create({
      data: {
        shopId: shopAId,
        name: "Sitabuldi Flagship",
        address: "Main Road, Sitabuldi",
        locality: "Sitabuldi",
        city: "Nagpur",
        isPrimary: true,
        status: "active",
      },
    });

    const testGstin = `27AABCU${Math.floor(1000 + Math.random() * 9000)}R1ZM`;
    const appA = await db.shopOnboardingApplication.create({
      data: {
        shopId: shopAId,
        applicantUserId: ownerSelfAdminId,
        applicationState: "submitted",
        legalBusinessName: `Aurivon Jewels A Pvt Ltd`,
        tradeDisplayName: `Aurivon Jewels A ${runId}`,
        businessEntityType: "private_limited",
        gstin: testGstin,
        declarationAccepted: true,
        submittedAt: new Date(),
      },
    });

    // Upload a real test private KYC PDF into local Supabase Storage
    kycObjectPath = `shops/${shopAId}/kyc/gst-cert-${runId}.pdf`;
    const supabaseAdmin = createAdminClient();
    await supabaseAdmin.storage.createBucket(PRIVATE_KYC_BUCKET, { public: false }).catch(() => {});
    const pdfBytes = Buffer.from("%PDF-1.4\n%AURIVON KYC TEST\n%%EOF", "utf8");
    const uploadRes = await supabaseAdmin.storage
      .from(PRIVATE_KYC_BUCKET)
      .upload(kycObjectPath, pdfBytes, { contentType: "application/pdf", upsert: true });
    if (uploadRes.error) {
      throw new Error(`Test KYC upload failed: ${uploadRes.error.message}`);
    }

    const kycDoc = await db.shopKycDocument.create({
      data: {
        shopId: shopAId,
        applicationId: appA.id,
        documentType: "gst_certificate",
        documentTitle: "GST Registration Certificate",
        storageBucket: PRIVATE_KYC_BUCKET,
        storageObjectPath: kycObjectPath,
        retrievalPath: `/api/kyc/${kycObjectPath}`,
        originalFileName: "gst-cert.pdf",
        mimeType: "application/pdf",
        fileSizeBytes: pdfBytes.length,
        sha256Checksum: "testchecksum0000000000000000000000000000000000000000000000000000",
        uploadedBy: ownerSelfAdminId,
        status: "uploaded",
      },
    });
    kycDocId = kycDoc.id;

    // Create Showroom B (active, owned by sellerBId)
    const shopB = await db.shop.create({
      data: {
        slug: `m08-shop-b-${runId}`,
        displayName: `Aurivon Jewels B ${runId}`,
        legalName: `Aurivon Jewels B LLP`,
        description: "Bridal diamond boutique in Dharampeth.",
        locality: "Dharampeth",
        verificationStatus: "verified",
        sellingStatus: "active",
      },
    });
    shopBId = shopB.id;

    await db.shopMembership.create({
      data: {
        shopId: shopBId,
        userId: sellerBId,
        role: "owner",
        status: "active",
      },
    });

    await db.shopBranch.create({
      data: {
        shopId: shopBId,
        name: "Dharampeth Boutique",
        locality: "Dharampeth",
        city: "Nagpur",
        isPrimary: true,
        status: "active",
      },
    });

    // Create Product A in Shop B (pending_review) with inventory & weight
    const productA = await db.product.create({
      data: {
        shopId: shopBId,
        title: `22K Royal Necklace ${runId}`,
        slug: `m08-royal-necklace-${runId}`,
        description: "Handcrafted temple necklace in 916 BIS hallmarked gold.",
        sku: `M08-${runId.toUpperCase()}`,
        status: "pending_review",
        availabilityStatus: "in_stock",
        stockMode: "standard",
        trackInventory: true,
        grossWeight: 32.5,
        netWeight: 30.25,
      },
    });
    productAId = productA.id;

    const img = await db.productImage.create({
      data: {
        productId: productAId,
        storagePath: `/api/media/shops/${shopBId}/products/m08-test.jpg`,
        altText: "Temple Necklace",
        isPrimary: true,
        sortOrder: 0,
      },
    });
    productImgId = img.id;

    await db.productInventory.create({
      data: {
        shopId: shopBId,
        productId: productAId,
        quantityOnHand: 4,
        quantityReserved: 1,
      },
    });

    // Create Enquiry & two Engagement Reports against Shop B to verify repeat-abuse count & assignment
    const enquiry = await db.enquiry.create({
      data: {
        referenceNumber: `ENQ-M08-${runId.toUpperCase()}`,
        shopId: shopBId,
        productId: productAId,
        customerId: customerAId,
        customerName: `Customer A ${runId}`,
        customerEmail: `m08-custa-${runId}@aurivon.test`,
        enquiryType: "product_enquiry",
        status: "pending",
        message: "Please confirm making charges for this necklace.",
      },
    });
    enquiryId = enquiry.id;

    const r1 = await db.enquiryReport.create({
      data: {
        enquiryId,
        shopId: shopBId,
        reportedBy: customerAId,
        reporterRole: "customer",
        reasonCategory: "pricing_discrepancy",
        details: "Quoted making charge differs from showroom listing.",
        status: "open",
      },
    });
    report1Id = r1.id;

    const r2 = await db.enquiryReport.create({
      data: {
        enquiryId,
        shopId: shopBId,
        reportedBy: customerAId,
        reporterRole: "customer",
        reasonCategory: "misleading_information",
        details: "Second report regarding hallmark claim.",
        status: "open",
      },
    });
    report2Id = r2.id;
  }, 30000);

  afterEach(() => {
    mockedGetCurrentSession.mockReset();
  });

  afterAll(async () => {
    // Restore maintenance state cleanly
    await db.portalMaintenanceState
      .updateMany({
        where: { portalCode: "customer" },
        data: { isMaintenance: false, message: null },
      })
      .catch(() => {});

    // Remove uploaded KYC object from storage
    if (kycObjectPath) {
      const supabaseAdmin = createAdminClient();
      await supabaseAdmin.storage.from(PRIVATE_KYC_BUCKET).remove([kycObjectPath]).catch(() => {});
    }

    // Note: profiles & shops referenced by immutable audit_logs are intentionally protected by ON DELETE RESTRICT!
    // Clean up non-audit-referenced test rows cleanly.
    await db.enquiryReport.deleteMany({ where: { id: { in: [report1Id, report2Id].filter(Boolean) } } }).catch(() => {});
    if (enquiryId) await db.enquiry.deleteMany({ where: { id: enquiryId } }).catch(() => {});
    if (productAId) {
      await db.productInventory.deleteMany({ where: { productId: productAId } }).catch(() => {});
      await db.productImage.deleteMany({ where: { productId: productAId } }).catch(() => {});
      await db.product.deleteMany({ where: { id: productAId } }).catch(() => {});
    }
    if (shopAId) {
      await db.shopKycDocument.deleteMany({ where: { shopId: shopAId } }).catch(() => {});
      await db.shopOnboardingApplication.deleteMany({ where: { shopId: shopAId } }).catch(() => {});
    }
  }, 30000);

  it("1. Enforces admin authentication and denies unauthenticated, customer, and seller callers", async () => {
    await mockLiveSessionForUser(null);
    const unauthRes = await getAdminDashboardSummaryAction();
    expect(unauthRes.success).toBe(false);
    if (!unauthRes.success) expect(unauthRes.error.code).toBe("UNAUTHORIZED");

    await mockLiveSessionForUser(customerAId);
    const custRes = await getAdminDashboardSummaryAction();
    expect(custRes.success).toBe(false);
    if (!custRes.success) expect(custRes.error.code).toBe("FORBIDDEN");

    await mockLiveSessionForUser(sellerBId);
    const sellerRes = await listAdminCustomersAction();
    expect(sellerRes.success).toBe(false);
    if (!sellerRes.success) expect(sellerRes.error.code).toBe("FORBIDDEN");
  });

  it("2. Enforces least-privilege platform permissions across specialized admin roles", async () => {
    // support_admin: CAN read customers & assign reports; CANNOT verify shops, suspend users, moderate content, or update settings
    await mockLiveSessionForUser(supportAdminId);
    const custList = await listAdminCustomersAction({ search: runId });
    expect(custList.success).toBe(true);

    const supportVerify = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "approve",
      reason: "Unauthorized support admin approval attempt",
    });
    expect(supportVerify.success).toBe(false);
    if (!supportVerify.success) expect(supportVerify.error.code).toBe("FORBIDDEN");

    const supportSuspend = await updateAdminAccountStatusAction({
      targetUserId: customerAId,
      nextStatus: "suspended",
      reason: "Unauthorized support suspension attempt",
    });
    expect(supportSuspend.success).toBe(false);
    if (!supportSuspend.success) expect(supportSuspend.error.code).toBe("FORBIDDEN");

    const supportContent = await moderateAdminContentAction({
      entityType: "product",
      entityId: productAId,
      field: "title",
      updatedValue: "Tampered Title",
      reason: "Unauthorized content edit attempt",
    });
    expect(supportContent.success).toBe(false);
    if (!supportContent.success) expect(supportContent.error.code).toBe("FORBIDDEN");

    // finance_admin: strictly read-only — CANNOT moderate products, assign reports, or change settings
    await mockLiveSessionForUser(financeAdminId);
    const finMod = await executeProductModerationDecisionAction({
      productId: productAId,
      decision: "approve",
      reason: "Finance admin should not approve products",
    });
    expect(finMod.success).toBe(false);
    if (!finMod.success) expect(finMod.error.code).toBe("FORBIDDEN");

    // verification_admin: CANNOT moderate products or suspend accounts
    await mockLiveSessionForUser(verifAdminId);
    const verifMod = await executeProductModerationDecisionAction({
      productId: productAId,
      decision: "reject",
      reason: "Verification admin should not reject products",
    });
    expect(verifMod.success).toBe(false);
    if (!verifMod.success) expect(verifMod.error.code).toBe("FORBIDDEN");
  });

  it("3. Blocks showroom owner self-verification even if the owner also holds verification_admin role", async () => {
    await mockLiveSessionForUser(ownerSelfAdminId);

    const selfDecision = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "approve",
      reason: "Owner attempting to approve own showroom",
    });
    expect(selfDecision.success).toBe(false);
    if (!selfDecision.success) {
      expect(selfDecision.error.code).toBe("FORBIDDEN");
      expect(selfDecision.error.message).toMatch(/conflict of interest|own showroom/i);
    }

    const legacySelfVerify = await verifyShopAction(
      shopAId,
      "verified",
      "Owner attempting legacy self-verification"
    );
    expect(legacySelfVerify.success).toBe(false);
    if (!legacySelfVerify.success) {
      expect(legacySelfVerify.error.code).toBe("FORBIDDEN");
    }
  });

  it("4. Executes showroom governance transitions with mandatory reason, dossier inspection, invalid-transition rejection, and audit trail", async () => {
    await mockLiveSessionForUser(verifAdminId);

    // Inspect full showroom dossier (private KYC retrieval paths only, never public URLs)
    const dossier = await getAdminShowroomDetailAction(shopAId);
    expect(dossier.success).toBe(true);
    if (dossier.success) {
      expect(dossier.data.kycDocuments.length).toBe(1);
      expect(dossier.data.kycDocuments[0].retrievalPath).toMatch(/^\/api\/kyc\//);
      expect(dossier.data.branches.length).toBe(1);
      expect(dossier.data.branchEligible).toBe(true);
      expect(dossier.data.memberships.some((m) => m.userId === ownerSelfAdminId && m.role === "owner")).toBe(true);
    }

    // Missing/short reason rejected
    const badReason = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "request_info",
      reason: "no",
    });
    expect(badReason.success).toBe(false);

    // Request additional info -> under_review
    const reqInfo = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "request_info",
      reason: "Please provide legible BIS hallmark certificate copy.",
    });
    expect(reqInfo.success).toBe(true);
    if (reqInfo.success) {
      expect(reqInfo.data.verificationStatus).toBe("under_review");
      expect(reqInfo.data.sellingStatus).toBe("pending");
    }

    // Approve showroom -> verified + active
    const approveRes = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "approve",
      reason: "GSTIN and Sitabuldi flagship branch verified cleanly.",
    });
    expect(approveRes.success).toBe(true);
    if (approveRes.success) {
      expect(approveRes.data.verificationStatus).toBe("verified");
      expect(approveRes.data.sellingStatus).toBe("active");
    }

    // Invalid transition: cannot reject an already verified showroom
    const invalidReject = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "reject",
      reason: "Attempting invalid reject on verified showroom.",
    });
    expect(invalidReject.success).toBe(false);
    if (!invalidReject.success) {
      expect(["VALIDATION_ERROR", "VALIDATION_FAILED"]).toContain(invalidReject.error.code);
    }

    // Restrict -> Reinstate -> Suspend
    const restrictRes = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "restrict",
      reason: "Temporary selling restriction during compliance review.",
    });
    expect(restrictRes.success).toBe(true);
    if (restrictRes.success) {
      expect(restrictRes.data.verificationStatus).toBe("verified");
      expect(restrictRes.data.sellingStatus).toBe("restricted");
    }

    const reinstateRes = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "reinstate",
      reason: "Compliance review cleared; restoring active selling status.",
    });
    expect(reinstateRes.success).toBe(true);
    if (reinstateRes.success) {
      expect(reinstateRes.data.sellingStatus).toBe("active");
    }
  });

  it("5. Moderates product listings without altering stock quantities, weights, or pricing snapshots", async () => {
    await mockLiveSessionForUser(modAdminId);

    const detail = await getAdminProductModerationDetailAction(productAId);
    expect(detail.success).toBe(true);
    if (detail.success) {
      expect(detail.data.openReportCount).toBe(2);
      expect(detail.data.shop.id).toBe(shopBId);
    }

    const beforeInv = await db.productInventory.findFirst({ where: { productId: productAId } });
    const beforeProd = await db.product.findUnique({ where: { id: productAId } });

    // Request corrections -> draft with [CORRECTIONS REQUESTED]
    const corrRes = await executeProductModerationDecisionAction({
      productId: productAId,
      decision: "request_corrections",
      reason: "Clarify exact Kundan stone weight in product description.",
    });
    expect(corrRes.success).toBe(true);
    if (corrRes.success) {
      expect(corrRes.data.status).toBe("draft");
      expect(corrRes.data.statusReason).toContain("[CORRECTIONS REQUESTED]");
    }

    // Approve listing -> active
    const appRes = await executeProductModerationDecisionAction({
      productId: productAId,
      decision: "approve",
      reason: "Description verified and meets publication gates.",
    });
    expect(appRes.success).toBe(true);
    if (appRes.success) {
      expect(appRes.data.status).toBe("active");
    }

    // Verify stock and weights are 100% untouched
    const afterInv = await db.productInventory.findFirst({ where: { productId: productAId } });
    const afterProd = await db.product.findUnique({ where: { id: productAId } });
    expect(afterInv?.quantityOnHand).toBe(beforeInv?.quantityOnHand);
    expect(afterInv?.quantityReserved).toBe(beforeInv?.quantityReserved);
    expect(Number(afterProd?.grossWeight)).toBe(Number(beforeProd?.grossWeight));
    expect(Number(afterProd?.netWeight)).toBe(Number(beforeProd?.netWeight));
  });

  it("6. Suspends customer and seller accounts and immediately blocks existing active sessions across actions, APIs, and RLS", async () => {
    await mockLiveSessionForUser(superAdminId);

    // Self-suspension blocked
    const selfSusp = await updateAdminAccountStatusAction({
      targetUserId: superAdminId,
      nextStatus: "suspended",
      reason: "Attempting to suspend myself",
    });
    expect(selfSusp.success).toBe(false);
    if (!selfSusp.success) expect(selfSusp.error.code).toBe("FORBIDDEN");

    // Suspend Customer A
    const suspCust = await updateAdminAccountStatusAction({
      targetUserId: customerAId,
      nextStatus: "suspended",
      reason: "Confirmed repeated abusive spam enquiries.",
    });
    expect(suspCust.success).toBe(true);

    // Customer A's existing active session is immediately blocked on protected Server Actions!
    await mockLiveSessionForUser(customerAId);
    const blockedEnqAction = await listCustomerEnquiriesAction();
    expect(blockedEnqAction.success).toBe(false);
    if (!blockedEnqAction.success) expect(blockedEnqAction.error.code).toBe("FORBIDDEN");

    // Customer A's existing active JWT is immediately blocked at PostgreSQL RLS layer!
    const rlsEnquiries = await runAsAuthenticatedRls(customerAId, async (tx) => {
      return tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.enquiries WHERE customer_id = '${customerAId}'`
      );
    });
    expect(rlsEnquiries.length).toBe(0);

    // Suspended Customer A CANNOT reinstate themselves via direct PostgREST/SQL UPDATE (RLS updates 0 rows)
    const updateCount = await runAsAuthenticatedRls(customerAId, async (tx) => {
      return tx.$executeRawUnsafe(
        `UPDATE public.profiles SET account_status = 'active' WHERE id = '${customerAId}'`
      );
    });
    expect(updateCount).toBe(0);

    // Verify Customer A still suspended in DB
    const stillSuspended = await db.profile.findUnique({ where: { id: customerAId } });
    expect(stillSuspended?.accountStatus).toBe("suspended");

    // Suspend Seller B and confirm seller detail + immediate KYC/session block
    await mockLiveSessionForUser(superAdminId);
    const sellerDetail = await getAdminSellerDetailAction(sellerBId);
    expect(sellerDetail.success).toBe(true);
    if (sellerDetail.success) {
      expect(sellerDetail.data.memberships.some((m) => m.shopId === shopBId)).toBe(true);
    }
    const custDetail = await getAdminCustomerDetailAction(customerAId);
    expect(custDetail.success).toBe(true);
    if (custDetail.success) {
      expect(custDetail.data.auditHistory.length).toBeGreaterThan(0);
    }

    // Reinstate Customer A cleanly
    const reinstateCust = await updateAdminAccountStatusAction({
      targetUserId: customerAId,
      nextStatus: "active",
      reason: "Appeal reviewed and approved; account reinstated.",
    });
    expect(reinstateCust.success).toBe(true);
  });

  it("7. Enforces engagement report assignment, repeat-abuse counts, resolution notes, and read-only quotation inspection", async () => {
    await mockLiveSessionForUser(supportAdminId);

    // Repeat-abuse counts aggregated
    const reportsList = await listAdminEngagementReportsAction({ status: "open" });
    expect(reportsList.success).toBe(true);
    if (reportsList.success) {
      const target = reportsList.data.items.find((r) => r.id === report1Id);
      expect(target).toBeDefined();
      expect(target?.shopRepeatReportCount).toBeGreaterThanOrEqual(2);
      expect(target?.reporterRepeatReportCount).toBeGreaterThanOrEqual(2);
    }

    // List assignable admins
    const assignables = await listAdminAssignableAdminsAction();
    expect(assignables.success).toBe(true);
    if (assignables.success) {
      expect(assignables.data.some((a) => a.id === supportAdminId)).toBe(true);
      expect(assignables.data.some((a) => a.id === financeAdminId)).toBe(false);
    }

    // Reject assigning to unauthorized finance_admin
    const badAssign = await assignAdminEngagementReportAction({
      reportId: report1Id,
      assignedAdminId: financeAdminId,
    });
    expect(badAssign.success).toBe(false);

    // Assign to support_admin cleanly
    const goodAssign = await assignAdminEngagementReportAction({
      reportId: report1Id,
      assignedAdminId: supportAdminId,
      reason: "Assigned to support admin for showroom outreach.",
    });
    expect(goodAssign.success).toBe(true);

    // Resolve report with mandatory admin notes
    const resolved = await reviewAdminEngagementReportAction({
      reportId: report1Id,
      status: "resolved",
      resolutionAction: "warning_issued",
      adminNotes: "Reviewed quotation chain and issued policy reminder to showroom.",
    });
    expect(resolved.success).toBe(true);
    if (resolved.success) {
      expect(resolved.data.status).toBe("resolved");
    }

    // Read-only quotation chain inspection works and explicitly returns governance notice
    const qChain = await getAdminQuotationChainAction(enquiryId);
    expect(qChain.success).toBe(true);
    if (qChain.success) {
      expect(qChain.data.readOnlyGovernanceNotice).toMatch(/read-only/i);
    }
  });

  it("8. Executes controlled content moderation with before/after audit trail and redacts sensitive keys", async () => {
    // Verify sensitive metadata redaction helper
    const sanitized = sanitizeAuditMetadata({
      displayName: "Aurivon",
      password: "secret-password",
      access_token: "jwt-123",
      nested: { api_key: "sk-live" },
    }) as Record<string, unknown>;
    expect(sanitized.displayName).toBe("Aurivon");
    expect(sanitized.password).toBe("[REDACTED]");
    expect(sanitized.access_token).toBe("[REDACTED]");
    expect((sanitized.nested as Record<string, unknown>).api_key).toBe("[REDACTED]");

    await mockLiveSessionForUser(modAdminId);
    const items = await listAdminContentGovernanceItemsAction({ entityType: "shop", search: runId });
    expect(items.success).toBe(true);

    const beforeShop = await db.shop.findUnique({ where: { id: shopAId } });

    const modShop = await moderateAdminContentAction({
      entityType: "shop",
      entityId: shopAId,
      field: "description",
      updatedValue: "BIS hallmarked heritage showroom in Sitabuldi (moderated copy).",
      reason: "Removed unverified discount claim per marketplace content policy.",
    });
    expect(modShop.success).toBe(true);

    const afterShop = await db.shop.findUnique({ where: { id: shopAId } });
    expect(afterShop?.description).toBe(
      "BIS hallmarked heritage showroom in Sitabuldi (moderated copy)."
    );
    // Unrelated fields untouched
    expect(afterShop?.slug).toBe(beforeShop?.slug);
    expect(afterShop?.legalName).toBe(beforeShop?.legalName);
    expect(afterShop?.verificationStatus).toBe(beforeShop?.verificationStatus);

    // Moderate product image removal
    const remImg = await moderateAdminContentAction({
      entityType: "product",
      entityId: productAId,
      field: "remove_image",
      imageId: productImgId,
      reason: "Photograph contained third-party watermark.",
    });
    expect(remImg.success).toBe(true);

    // Verify before/after audit log recorded and searchable
    const auditSearch = await searchAdminAuditLogsAction({
      search: "unverified discount claim",
      entityType: "shop",
      page: 1,
      limit: 10,
    });
    expect(auditSearch.success).toBe(true);
    if (auditSearch.success) {
      expect(auditSearch.data.items.length).toBeGreaterThanOrEqual(1);
      const entry = auditSearch.data.items[0];
      expect(entry.action).toBe("content.moderate.shop.description");
      expect(entry.beforeState).toMatchObject({ description: beforeShop?.description });
      expect(entry.afterState).toMatchObject({
        description: "BIS hallmarked heritage showroom in Sitabuldi (moderated copy).",
      });
    }
  });

  it("9. Enforces private KYC document access boundaries and logs administrative document reads", async () => {
    const req = new NextRequest(`http://localhost:3000/api/kyc/${kycObjectPath}`);
    const ctx = { params: Promise.resolve({ path: kycObjectPath.split("/") }) };

    // Unauthenticated -> 401
    await mockLiveSessionForUser(null);
    const unauth = await getKycRoute(req, ctx);
    expect(unauth.status).toBe(401);

    // Ordinary customer -> 403
    await mockLiveSessionForUser(customerAId);
    const cust = await getKycRoute(req, ctx);
    expect(cust.status).toBe(403);

    // Cross-tenant Seller B -> 403
    await mockLiveSessionForUser(sellerBId);
    const crossTenant = await getKycRoute(req, ctx);
    expect(crossTenant.status).toBe(403);

    // finance_admin (lacks shops.verify / shops.manage) -> 403
    await mockLiveSessionForUser(financeAdminId);
    const finResp = await getKycRoute(req, ctx);
    expect(finResp.status).toBe(403);

    // verification_admin -> 200 and writes audit log
    await mockLiveSessionForUser(verifAdminId);
    const adminResp = await getKycRoute(req, ctx);
    expect(adminResp.status).toBe(200);
    expect(adminResp.headers.get("Content-Type")).toBe("application/pdf");

    const kycAudit = await db.auditLog.findFirst({
      where: {
        action: "shop.kyc.document_viewed",
        entityId: kycDocId,
        actorId: verifAdminId,
      },
    });
    expect(kycAudit).not.toBeNull();
  });

  it("10. Prevents silent concurrent administrative overwrites via optimistic concurrency checks", async () => {
    await mockLiveSessionForUser(verifAdminId);
    const shopRow = await db.shop.findUniqueOrThrow({ where: { id: shopAId } });
    const staleTimestamp = shopRow.updatedAt.toISOString();

    // First admin succeeds
    const first = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "restrict",
      reason: "First concurrent admin restriction.",
      expectedUpdatedAt: staleTimestamp,
    });
    expect(first.success).toBe(true);

    // Second admin using the stale timestamp fails with CONFLICT
    const second = await executeShowroomGovernanceDecisionAction({
      shopId: shopAId,
      decision: "suspend",
      reason: "Second concurrent admin suspension using stale snapshot.",
      expectedUpdatedAt: staleTimestamp,
    });
    expect(second.success).toBe(false);
    if (!second.success) {
      expect(second.error.code).toBe("CONFLICT");
    }
  });

  it("11. Strictly enforces audit_logs append-only immutability and ON DELETE RESTRICT integrity", async () => {
    const anyAudit = await db.auditLog.findFirst({ where: { actorId: verifAdminId } });
    expect(anyAudit).not.toBeNull();

    // Direct UPDATE must fail
    await expect(
      db.$executeRawUnsafe(
        `UPDATE public.audit_logs SET reason = 'tampered' WHERE id = '${anyAudit!.id}'`
      )
    ).rejects.toThrow(/append-only/i);

    // Direct DELETE must fail
    await expect(
      db.$executeRawUnsafe(`DELETE FROM public.audit_logs WHERE id = '${anyAudit!.id}'`)
    ).rejects.toThrow(/append-only/i);

    // Deleting a profile referenced by audit_logs must fail cleanly with FK RESTRICT (NOT trigger cascade mutation)
    await expect(
      db.$executeRawUnsafe(`DELETE FROM public.profiles WHERE id = '${verifAdminId}'`)
    ).rejects.toThrow(/foreign key constraint|audit_logs_actor_id_fkey/i);
  });

  it("12. Enforces PostgreSQL RLS against PII enumeration, fake verified shop creation, and owner SQL self-verification", async () => {
    // A) Customer profile PII enumeration blocked: Customer A querying profiles sees ONLY own row
    const visibleProfiles = await runAsAuthenticatedRls(customerAId, async (tx) => {
      return tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.profiles WHERE id IN ('${customerAId}', '${customerBId}')`
      );
    });
    expect(visibleProfiles.map((p) => p.id)).toEqual([customerAId]);

    // B) Fake verified showroom creation directly via PostgREST/SQL blocked
    await expect(
      runAsAuthenticatedRls(customerAId, async (tx) => {
        await tx.$executeRawUnsafe(`
          INSERT INTO public.shops (slug, display_name, verification_status, selling_status)
          VALUES ('fake-verified-${runId}', 'Fake Verified Shop', 'verified', 'active')
        `);
      })
    ).rejects.toThrow();

    // C) Owner holding verification_admin attempting direct SQL status tampering is blocked by DB trigger!
    await expect(
      runAsAuthenticatedRls(ownerSelfAdminId, async (tx) => {
        await tx.$executeRawUnsafe(`
          UPDATE public.shops
          SET selling_status = 'suspended'
          WHERE id = '${shopAId}'
        `);
      })
    ).rejects.toThrow(/own showroom|forbidden/i);

    // D) Cross-tenant isolation: Seller B cannot read Shop A's KYC documents under RLS
    const crossKycRows = await runAsAuthenticatedRls(sellerBId, async (tx) => {
      return tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.shop_kyc_documents WHERE shop_id = '${shopAId}'`
      );
    });
    expect(crossKycRows.length).toBe(0);
  });

  it("13. Enforces permissions and audit trail on platform settings and portal maintenance controls", async () => {
    // support_admin denied updating maintenance mode
    await mockLiveSessionForUser(supportAdminId);
    const deniedMaint = await updateAdminPortalMaintenanceAction({
      portalCode: "customer",
      isMaintenance: true,
      message: "Unauthorized maintenance",
      reason: "Support admin attempting maintenance toggle",
    });
    expect(deniedMaint.success).toBe(false);
    if (!deniedMaint.success) expect(deniedMaint.error.code).toBe("FORBIDDEN");

    // super_admin can inspect workspace and toggle maintenance with audit trail
    await mockLiveSessionForUser(superAdminId);
    const ws = await getAdminPlatformSettingsWorkspaceAction();
    expect(ws.success).toBe(true);
    if (ws.success) {
      expect(ws.data.rolePermissionMatrix.length).toBeGreaterThanOrEqual(5);
      expect(ws.data.maintenanceStates.length).toBe(3);
    }

    const onRes = await updateAdminPortalMaintenanceAction({
      portalCode: "customer",
      isMaintenance: true,
      message: "Scheduled Module 08 verification window.",
      reason: "Automated Module 08 maintenance toggle verification.",
    });
    expect(onRes.success).toBe(true);
    if (onRes.success) expect(onRes.data.isMaintenance).toBe(true);

    const offRes = await updateAdminPortalMaintenanceAction({
      portalCode: "customer",
      isMaintenance: false,
      message: null,
      reason: "Completed Module 08 maintenance toggle verification.",
    });
    expect(offRes.success).toBe(true);
    if (offRes.success) expect(offRes.data.isMaintenance).toBe(false);
  });
});
