import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";

// Load .env.local if not pre-injected into process.env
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

const cookieStoreMap = vi.hoisted(() => new Map<string, string>());

vi.mock("server-only", () => ({}));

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
}));

import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  registerCustomerAction,
  signInWithPortalAction,
  signOutAction,
} from "@/actions/auth";
import {
  getShopOnboardingWorkspaceAction,
  removeShopKycDocumentAction,
  saveShopOnboardingDraftAction,
  startJewellerOnboardingAction,
  submitShopOnboardingApplicationAction,
  uploadShopKycDocumentAction,
} from "@/actions/onboarding";
import { getPublicShopBySlugAction, listPublicShopsAction } from "@/actions/shops";
import { PRIVATE_KYC_BUCKET } from "@/lib/onboarding/kyc-policy";
import { GET as kycRouteGet } from "@/app/api/kyc/[...path]/route";
import { GET as mediaRouteGet } from "@/app/api/media/[...path]/route";

const VALID_PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "utf8"
);
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

const hasLiveSupabase = Boolean(
  process.env.DATABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
);
const describeE2E = hasLiveSupabase ? describe : describe.skip;

describeE2E("Module 04A E2E: Jeweller Onboarding, KYC Vault & Security Boundaries", () => {
  const runTag = `${Date.now().toString(36)}`;
  const testPassword = "KycOnboarding!2026";

  const ownerAEmail = `onboard.owner.a.${runTag}@example.com`;
  const ownerBEmail = `onboard.owner.b.${runTag}@example.com`;
  const staffAEmail = `onboard.staff.a.${runTag}@example.com`;
  const customerEmail = `onboard.customer.${runTag}@example.com`;
  const verAdminEmail = `onboard.vadmin.${runTag}@example.com`;
  const modAdminEmail = `onboard.madmin.${runTag}@example.com`;
  const orphanEmail = `onboard.orphan.${runTag}@example.com`;

  const uniqueNum = String(Date.now()).slice(-4);
  const sampleGstinA = `27ONBDA${uniqueNum}R1Z5`;
  const samplePanA = `ONBDA${uniqueNum}R`;

  let ownerAUserId = "";
  let ownerBUserId = "";
  let staffAUserId = "";
  let customerUserId = "";
  let verAdminUserId = "";
  let modAdminUserId = "";

  let shopAId = "";
  let shopASlug = "";
  let shopBId = "";

  let uploadedPdfPath = "";
  let uploadedPdfDocId = "";
  let uploadedPngDocId = "";
  let uploadedPngPath = "";

  beforeAll(async () => {
    cookieStoreMap.clear();
    const supabaseAdmin = createAdminClient();

    const createTestUser = async (email: string, name: string) => {
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: testPassword,
        email_confirm: true,
        user_metadata: { display_name: name },
      });
      if (error || !data.user) {
        throw new Error(`Bootstrap user failed for ${email}: ${error?.message || "unknown"}`);
      }
      await db.profile.upsert({
        where: { id: data.user.id },
        update: { displayName: name, email, accountStatus: "active" },
        create: { id: data.user.id, displayName: name, email, accountStatus: "active" },
      });
      return data.user.id;
    };

    staffAUserId = await createTestUser(staffAEmail, "Staff A No KYC");
    verAdminUserId = await createTestUser(verAdminEmail, "Verification Admin Test");
    modAdminUserId = await createTestUser(modAdminEmail, "Moderation Admin Test");

    await db.platformRoleAssignment.upsert({
      where: { userId_roleCode: { userId: verAdminUserId, roleCode: "verification_admin" } },
      update: { revokedAt: null },
      create: { userId: verAdminUserId, roleCode: "verification_admin" },
    });

    await db.platformRoleAssignment.upsert({
      where: { userId_roleCode: { userId: modAdminUserId, roleCode: "moderation_admin" } },
      update: { revokedAt: null },
      create: { userId: modAdminUserId, roleCode: "moderation_admin" },
    });
  });

  afterAll(async () => {
    cookieStoreMap.clear();
    const supabaseAdmin = createAdminClient();

    try {
      const pathsToRemove = [uploadedPdfPath, uploadedPngPath].filter(Boolean);
      if (pathsToRemove.length > 0) {
        await supabaseAdmin.storage.from(PRIVATE_KYC_BUCKET).remove(pathsToRemove);
      }

      const shopIds = [shopAId, shopBId].filter(Boolean);
      if (shopIds.length > 0) {
        await db.shopKycDocument.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shopOnboardingApplication.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shop.updateMany({
          where: { id: { in: shopIds } },
          data: { sellingStatus: "suspended", verificationStatus: "rejected" },
        });
      }

      const userIds = [
        ownerAUserId,
        ownerBUserId,
        staffAUserId,
        customerUserId,
        verAdminUserId,
        modAdminUserId,
      ].filter(Boolean);

      if (userIds.length > 0) {
        await db.platformRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
        await db.profile.updateMany({
          where: { id: { in: userIds } },
          data: { accountStatus: "suspended" },
        });
        for (const uid of userIds) {
          await supabaseAdmin.auth.admin.deleteUser(uid).catch(() => { });
        }
      }
    } catch {
      // Non-fatal cleanup
    }
  });

  it("1. Initializes atomic draft onboarding (`not_submitted` / `pending`), status history, and keeps shop hidden publicly", async () => {
    const startRes = await startJewellerOnboardingAction({
      ownerName: "Aarav Deshmukh",
      email: ownerAEmail,
      phone: "+919822110099",
      shopName: `Onboard Heritage Studio ${runTag}`,
      legalName: `Onboard Heritage Bullion Pvt Ltd ${runTag}`,
      businessEntityType: "private_limited",
      locality: "Dharampeth, Nagpur",
      address: "Plot 10, WHC Road",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440010",
      password: testPassword,
      submitImmediately: false,
    });

    expect(startRes.success).toBe(true);
    if (!startRes.success) return;

    expect(startRes.data.verificationStatus).toBe("not_submitted");
    expect(startRes.data.sellingStatus).toBe("pending");
    expect(startRes.data.redirectTo).toBe("/seller/onboarding");

    shopAId = startRes.data.shopId;
    shopASlug = startRes.data.shopSlug;

    const ownerProfile = await db.profile.findFirst({ where: { email: ownerAEmail } });
    expect(ownerProfile).toBeTruthy();
    ownerAUserId = ownerProfile!.id;

    // Associate plain staff member (no shop.kyc.read grant) for RBAC isolation testing
    await db.shopMembership.create({
      data: {
        shopId: shopAId,
        userId: staffAUserId,
        role: "staff",
        status: "active",
      },
    });

    const app = await db.shopOnboardingApplication.findUnique({ where: { shopId: shopAId } });
    expect(app?.applicationState).toBe("draft");
    expect(app?.currentStep).toBe(2);

    const history = await db.shopStatusHistory.findMany({ where: { shopId: shopAId } });
    expect(history.some((h) => h.newStatus === "not_submitted")).toBe(true);

    // Must never leak via public storefront
    const pubBySlug = await getPublicShopBySlugAction(shopASlug);
    expect(pubBySlug.success).toBe(false);
    const pubList = await listPublicShopsAction();
    expect(pubList.success).toBe(true);
    if (pubList.success) {
      expect(pubList.data.some((s) => s.id === shopAId)).toBe(false);
    }
  });

  it("2. Persists multi-step PostgreSQL draft with compliance identifiers and enforces duplicate GSTIN/PAN & email rejection without orphan auth users", async () => {
    await signOutAction();
    cookieStoreMap.clear();
    const loginA = await signInWithPortalAction({
      email: ownerAEmail,
      password: testPassword,
      portal: "seller",
    });
    expect(loginA.success).toBe(true);
    if (loginA.success) {
      // Unsubmitted drafts route seamlessly to /seller/onboarding by default
      expect(loginA.data.redirectTo).toBe("/seller/onboarding");
    }

    const saveStep2 = await saveShopOnboardingDraftAction(shopAId, {
      currentStep: 3,
      gstin: sampleGstinA.toLowerCase(),
      pan: samplePanA.toLowerCase(),
      bisHallmarkLicense: "BIS-NGP-88421",
      bisHallmarkAuthority: "BIS Nagpur Branch",
      bisHallmarkValidUntil: "2029-06-30",
      registeredAddressLine1: "42, Heritage Sarafa Square",
      locality: "Dharampeth, Nagpur",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440010",
      contactPersonName: "Aarav Deshmukh",
      contactPhone: "+91 98221 10099",
      contactEmail: ownerAEmail,
    });

    expect(saveStep2.success).toBe(true);
    if (!saveStep2.success) return;
    expect(saveStep2.data.gstin).toBe(sampleGstinA);
    expect(saveStep2.data.pan).toBe(samplePanA);
    expect(saveStep2.data.currentStep).toBe(3);

    // Reload across sessions directly from PostgreSQL
    const reloaded = await getShopOnboardingWorkspaceAction(shopAId);
    expect(reloaded.success).toBe(true);
    if (reloaded.success) {
      expect(reloaded.data.application.gstin).toBe(sampleGstinA);
      expect(reloaded.data.application.bisHallmarkLicense).toBe("BIS-NGP-88421");
      expect(reloaded.data.application.registeredAddressLine1).toBe("42, Heritage Sarafa Square");
    }

    // Attempt second signup with duplicate GSTIN and fresh email -> must reject and leave ZERO orphan auth user
    await signOutAction();
    cookieStoreMap.clear();

    const dupGstinRes = await startJewellerOnboardingAction({
      ownerName: "Orphan Test User",
      email: orphanEmail,
      phone: "+919822998877",
      shopName: `Duplicate GSTIN Shop ${runTag}`,
      locality: "Itwari",
      gstin: sampleGstinA,
      password: testPassword,
      submitImmediately: false,
    });

    expect(dupGstinRes.success).toBe(false);
    if (!dupGstinRes.success) {
      expect(dupGstinRes.error.code).toBe("CONFLICT");
    }

    const supabaseAdmin = createAdminClient();
    const { data: usersList } = await supabaseAdmin.auth.admin.listUsers({ perPage: 200 });
    const foundOrphan = usersList?.users.find(
      (u) => u.email?.toLowerCase() === orphanEmail.toLowerCase()
    );
    expect(foundOrphan).toBeUndefined();

    // Register unrelated Owner B cleanly for cross-tenant isolation tests
    const regB = await startJewellerOnboardingAction({
      ownerName: "Owner B Tester",
      email: ownerBEmail,
      phone: "+919822776655",
      shopName: `Competing Atelier ${runTag}`,
      locality: "Sadar",
      password: testPassword,
      submitImmediately: false,
    });
    expect(regB.success).toBe(true);
    if (regB.success) {
      shopBId = regB.data.shopId;
      const pB = await db.profile.findFirst({ where: { email: ownerBEmail } });
      ownerBUserId = pB?.id ?? "";
    }
  });

  it("3. Validates, stores, and retrieves private KYC docs in `private-kyc-documents` while blocking unauthorized readers & `/api/media`", async () => {
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerAEmail, password: testPassword, portal: "seller" });

    // Spoofed PDF bytes must fail magic-byte validation
    const spoofFd = new FormData();
    spoofFd.set("documentType", "gst_certificate");
    spoofFd.set(
      "file",
      new File([Buffer.from("not-a-real-pdf-script", "utf8")], "evil.pdf", {
        type: "application/pdf",
      })
    );
    const spoofUpload = await uploadShopKycDocumentAction(shopAId, spoofFd);
    expect(spoofUpload.success).toBe(false);
    if (!spoofUpload.success) {
      expect(spoofUpload.error.code).toBe("VALIDATION_FAILED");
    }

    // Authentic PDF upload succeeds into private bucket
    const pdfFd = new FormData();
    pdfFd.set("documentType", "gst_certificate");
    pdfFd.set("documentTitle", "FY26 GST Certificate");
    pdfFd.set("documentReference", "GST-DOC-REF-101");
    pdfFd.set("file", new File([VALID_PDF_BYTES], "gst-cert.pdf", { type: "application/pdf" }));
    const pdfUpload = await uploadShopKycDocumentAction(shopAId, pdfFd);
    expect(pdfUpload.success).toBe(true);
    if (!pdfUpload.success) return;

    uploadedPdfDocId = pdfUpload.data.id;
    uploadedPdfPath = pdfUpload.data.retrievalPath.replace(/^\/api\/kyc\//, "");

    expect(pdfUpload.data.storageBucket).toBe(PRIVATE_KYC_BUCKET);
    expect(pdfUpload.data.sha256Checksum).toHaveLength(64);
    expect(pdfUpload.data.fileSizeBytes).toBe(VALID_PDF_BYTES.length);

    // Second upload (PNG) + removal test
    const pngFd = new FormData();
    pngFd.set("documentType", "pan_card");
    pngFd.set("file", new File([VALID_PNG_BYTES], "pan-scan.png", { type: "image/png" }));
    const pngUpload = await uploadShopKycDocumentAction(shopAId, pngFd);
    expect(pngUpload.success).toBe(true);
    if (pngUpload.success) {
      uploadedPngDocId = pngUpload.data.id;
      uploadedPngPath = pngUpload.data.retrievalPath.replace(/^\/api\/kyc\//, "");
      const rmRes = await removeShopKycDocumentAction(shopAId, uploadedPngDocId);
      expect(rmRes.success).toBe(true);
    }

    // Verify bucket is strictly PRIVATE (public: false)
    const supabaseAdmin = createAdminClient();
    const { data: bucketMeta } = await supabaseAdmin.storage.getBucket(PRIVATE_KYC_BUCKET);
    expect(bucketMeta?.public).toBe(false);

    // Owner A reads private KYC doc via `/api/kyc/...` -> 200 OK
    const pathSegments = uploadedPdfPath.split("/");
    const ownerRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${uploadedPdfPath}`),
      { params: Promise.resolve({ path: pathSegments }) }
    );
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(ownerRes.headers.get("Cache-Control")).toContain("no-store");
    expect(ownerRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(Buffer.from(await ownerRes.arrayBuffer())).toEqual(VALID_PDF_BYTES);

    // Public `/api/media/...` route must strictly reject KYC paths -> 400
    const mediaAttempt = await mediaRouteGet(
      new NextRequest(`http://localhost:3000/api/media/${uploadedPdfPath}`),
      { params: Promise.resolve({ path: pathSegments }) }
    );
    expect(mediaAttempt.status).toBe(400);

    // Unauthenticated access -> 401
    await signOutAction();
    cookieStoreMap.clear();
    const unauthRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${uploadedPdfPath}`),
      { params: Promise.resolve({ path: pathSegments }) }
    );
    expect(unauthRes.status).toBe(401);

    // Random customer access -> 403
    const custReg = await registerCustomerAction({
      name: "Random Buyer",
      email: customerEmail,
      phone: "+919800001122",
      password: testPassword,
    });
    expect(custReg.success).toBe(true);
    const custProfile = await db.profile.findFirst({ where: { email: customerEmail } });
    customerUserId = custProfile?.id ?? "";

    const custRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${uploadedPdfPath}`),
      { params: Promise.resolve({ path: pathSegments }) }
    );
    expect(custRes.status).toBe(403);

    // Cross-shop Owner B -> 403
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerBEmail, password: testPassword, portal: "seller" });
    const crossShopRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${uploadedPdfPath}`),
      { params: Promise.resolve({ path: pathSegments }) }
    );
    expect(crossShopRes.status).toBe(403);

    // Plain Shop A `staff` (without explicit shop.kyc.read) -> 403 on route & workspace action
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: staffAEmail, password: testPassword, portal: "seller" });
    const staffWorkspace = await getShopOnboardingWorkspaceAction(shopAId);
    expect(staffWorkspace.success).toBe(false);
    const staffKycRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${uploadedPdfPath}`),
      { params: Promise.resolve({ path: pathSegments }) }
    );
    expect(staffKycRes.status).toBe(403);

    // Unrelated moderation_admin (no shops.verify / shops.manage) -> 403
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: modAdminEmail, password: testPassword, portal: "admin" });
    const modAdminRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${uploadedPdfPath}`),
      { params: Promise.resolve({ path: pathSegments }) }
    );
    expect(modAdminRes.status).toBe(403);

    // Verification Admin (`shops.verify`) -> 200 OK
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: verAdminEmail, password: testPassword, portal: "admin" });
    const verAdminRes = await kycRouteGet(
      new NextRequest(`http://localhost:3000/api/kyc/${uploadedPdfPath}`),
      { params: Promise.resolve({ path: pathSegments }) }
    );
    expect(verAdminRes.status).toBe(200);
  });

  it("4. Atomically submits onboarding application (`submitted` / `pending` without auto-activation) and blocks duplicate submissions", async () => {
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerAEmail, password: testPassword, portal: "seller" });

    // Declaration unchecked fails validation cleanly
    const missingDecl = await submitShopOnboardingApplicationAction(shopAId, {
      declarationAccepted: false,
    });
    expect(missingDecl.success).toBe(false);
    if (!missingDecl.success) {
      expect(missingDecl.error.code).toBe("VALIDATION_FAILED");
    }

    // Valid submission succeeds without automatic marketplace activation
    const submitRes = await submitShopOnboardingApplicationAction(shopAId, {
      declarationAccepted: true,
    });
    expect(submitRes.success).toBe(true);
    if (!submitRes.success) return;

    expect(submitRes.data.shop.verificationStatus).toBe("submitted");
    expect(submitRes.data.shop.sellingStatus).toBe("pending");
    expect(submitRes.data.application.applicationState).toBe("submitted");
    expect(
      submitRes.data.statusHistory.some(
        (h) => h.oldStatus === "not_submitted" && h.newStatus === "submitted"
      )
    ).toBe(true);

    // Duplicate submission is blocked cleanly
    const secondSubmit = await submitShopOnboardingApplicationAction(shopAId, {
      declarationAccepted: true,
    });
    expect(secondSubmit.success).toBe(false);
    if (!secondSubmit.success) {
      expect(secondSubmit.error.code).toBe("INVALID_STATE_TRANSITION");
    }

    // Still hidden from public storefront until manual Admin verification
    const pubRes = await getPublicShopBySlugAction(shopASlug);
    expect(pubRes.success).toBe(false);
  });

  it("5. Enforces fail-closed PostgreSQL RLS & status-tampering boundaries on direct client SQL requests", async () => {
    await expect(
      (async () => {
        await db.$executeRawUnsafe("SET ROLE authenticated;");
        try {
          await db.$executeRawUnsafe(
            `INSERT INTO public.shop_kyc_documents (shop_id, document_type, storage_object_path, retrieval_path, original_file_name, mime_type, file_size_bytes, sha256_checksum)
             VALUES ('${shopAId}', 'gst_certificate', 'shops/${shopAId}/kyc/forged.pdf', '/api/kyc/shops/${shopAId}/kyc/forged.pdf', 'forged.pdf', 'application/pdf', 120, '${"a".repeat(64)}');`
          );
        } finally {
          await db.$executeRawUnsafe("RESET ROLE;");
        }
      })()
    ).rejects.toThrow(/permission denied/i);

    await expect(
      (async () => {
        await db.$executeRawUnsafe("SET ROLE authenticated;");
        try {
          await db.$executeRawUnsafe(
            `UPDATE public.shop_onboarding_applications SET application_state = 'verified' WHERE shop_id = '${shopAId}';`
          );
        } finally {
          await db.$executeRawUnsafe("RESET ROLE;");
        }
      })()
    ).rejects.toThrow(/permission denied/i);

    await expect(
      (async () => {
        await db.$executeRawUnsafe("SET ROLE anon;");
        try {
          await db.$executeRawUnsafe("SELECT * FROM public.shop_kyc_documents;");
        } finally {
          await db.$executeRawUnsafe("RESET ROLE;");
        }
      })()
    ).rejects.toThrow(/permission denied/i);

    await expect(
      (async () => {
        await db.$executeRawUnsafe("SET ROLE anon;");
        try {
          await db.$executeRawUnsafe("SELECT * FROM public.shop_onboarding_applications;");
        } finally {
          await db.$executeRawUnsafe("RESET ROLE;");
        }
      })()
    ).rejects.toThrow(/permission denied/i);

    // Direct status self-activation tampering on `public.shops` as Owner A (`authenticated` + JWT claims) fails
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
        await tx.$executeRawUnsafe(
          `SELECT set_config('request.jwt.claim.sub', '${ownerAUserId}', true);`
        );
        await tx.$executeRawUnsafe(
          `SELECT set_config('request.jwt.claims', '{"sub":"${ownerAUserId}","role":"authenticated"}', true);`
        );
        await tx.$executeRawUnsafe(
          `UPDATE public.shops SET verification_status = 'verified', selling_status = 'active' WHERE id = '${shopAId}';`
        );
      })
    ).rejects.toThrow(/forbidden/i);

    const shopAAfterTamper = await db.shop.findUnique({ where: { id: shopAId } });
    expect(shopAAfterTamper?.verificationStatus).toBe("submitted");
    expect(shopAAfterTamper?.sellingStatus).toBe("pending");

    // Ensure uploaded doc row was not corrupted
    const preservedDoc = await db.shopKycDocument.findUnique({ where: { id: uploadedPdfDocId } });
    expect(preservedDoc?.status).toBe("uploaded");
  });
});
