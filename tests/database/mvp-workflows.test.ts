import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";

// Silently load .env.local if variables are not pre-injected in process.env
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
  getSessionSummaryAction,
  registerCustomerAction,
  registerSellerAction,
  signInWithPortalAction,
  signOutAction,
} from "@/actions/auth";
import {
  attachProductImageAction,
  executeBulkCatalogueImportAction,
  getPublicProductByIdAction,
  setPrimaryProductImageAction,
  uploadProductImageAction,
} from "@/actions/catalogue";
import { getPublicShopBySlugAction, updateShopProfileAction } from "@/actions/shops";
import { createShopBranchAction } from "@/actions/branches";
import {
  listCustomerEnquiriesAction,
  listShopEnquiriesAction,
  submitEnquiryAction,
  updateEnquiryStatusAction,
} from "@/actions/enquiries";
import { moderateProductAction, verifyShopAction } from "@/actions/admin";
import { GET as getMediaRoute } from "@/app/api/media/[...path]/route";

// Minimal valid 1x1 transparent PNG payload (passes magic byte checks and image/png MIME validation)
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

const hasLiveStack =
  Boolean(process.env.DATABASE_URL) &&
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
  Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

const describeMvp = hasLiveStack ? describe : describe.skip;

describeMvp("MVP End-to-End Integration Workflows (Auth SSR, Storage Gateway, Enquiries, Admin)", () => {
  const runSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const customerEmail = `mvp.customer.${runSuffix}@example.com`;
  const sellerEmail = `mvp.seller.${runSuffix}@example.com`;
  const adminEmail = `mvp.admin.${runSuffix}@example.com`;
  const testPassword = "TestPassword!2026";

  let customerUserId = "";
  let sellerUserId = "";
  let adminUserId = "";
  let createdShopId = "";
  let createdShopSlug = "";
  let activeProductId = "";
  let draftProductId = "";
  let uploadedStorageObjectPath = "";
  let createdEnquiryId = "";

  beforeAll(async () => {
    cookieStoreMap.clear();
    const supabaseAdmin = createAdminClient();
    const { data: adminCreated, error: adminErr } = await supabaseAdmin.auth.admin.createUser({
      email: adminEmail,
      password: testPassword,
      email_confirm: true,
    });
    if (adminErr || !adminCreated.user) {
      throw new Error(`Failed to bootstrap test admin account: ${adminErr?.message || "unknown"}`);
    }
    adminUserId = adminCreated.user.id;

    await db.profile.upsert({
      where: { id: adminUserId },
      update: {
        displayName: "MVP Test Super Admin",
        email: adminEmail,
        accountStatus: "active",
      },
      create: {
        id: adminUserId,
        displayName: "MVP Test Super Admin",
        email: adminEmail,
        accountStatus: "active",
      },
    });
    await db.platformRoleAssignment.upsert({
      where: {
        userId_roleCode: {
          userId: adminUserId,
          roleCode: "super_admin",
        },
      },
      update: { revokedAt: null },
      create: {
        userId: adminUserId,
        roleCode: "super_admin",
      },
    });
  });

  afterAll(async () => {
    cookieStoreMap.clear();
    const supabaseAdmin = createAdminClient();

    try {
      if (uploadedStorageObjectPath) {
        await supabaseAdmin.storage.from("product-images").remove([uploadedStorageObjectPath]);
      }
      if (createdEnquiryId) {
        await db.enquiry.deleteMany({ where: { id: createdEnquiryId } });
      }
      if (createdShopId) {
        await db.productImage.deleteMany({ where: { product: { shopId: createdShopId } } });
        await db.product.deleteMany({ where: { shopId: createdShopId } });
        // Archive test shop so audit log FK integrity remains intact and never appears in public listings
        await db.shop.update({
          where: { id: createdShopId },
          data: { sellingStatus: "suspended", verificationStatus: "rejected" },
        });
      }
      const userIds = [customerUserId, sellerUserId, adminUserId].filter(Boolean);
      if (userIds.length > 0) {
        await db.platformRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
        await db.profile.updateMany({
          where: { id: { in: userIds } },
          data: { accountStatus: "suspended" },
        });
        for (const uid of userIds) {
          await supabaseAdmin.auth.admin.deleteUser(uid).catch(() => {});
        }
      }
    } catch {
      // Non-fatal cleanup
    }
  });

  it("1. Customer registration establishes real Supabase Auth SSR session and enforces strict portal separation", async () => {
    const regRes = await registerCustomerAction({
      name: "Aarohi Kulkarni",
      email: customerEmail,
      phone: "+919876543210",
      password: testPassword,
    });

    expect(regRes.success).toBe(true);
    if (!regRes.success) return;

    const custProfile = await db.profile.findFirst({ where: { email: customerEmail } });
    expect(custProfile).toBeTruthy();
    customerUserId = custProfile!.id;

    await signOutAction();
    cookieStoreMap.clear();

    // Customer must be denied Jeweller portal access
    const sellerAttempt = await signInWithPortalAction({
      email: customerEmail,
      password: testPassword,
      portal: "seller",
    });
    expect(sellerAttempt.success).toBe(false);
    if (!sellerAttempt.success) {
      expect(sellerAttempt.error.code).toBe("FORBIDDEN");
    }

    // Cookies must have been cleared on portal rejection
    const afterReject = await getSessionSummaryAction();
    expect(afterReject.success && afterReject.data.authenticated).toBe(false);

    // Customer must be denied Admin portal access
    const adminAttempt = await signInWithPortalAction({
      email: customerEmail,
      password: testPassword,
      portal: "admin",
    });
    expect(adminAttempt.success).toBe(false);
    if (!adminAttempt.success) {
      expect(adminAttempt.error.code).toBe("FORBIDDEN");
    }

    // Customer sign-in to Customer portal succeeds cleanly
    const customerLogin = await signInWithPortalAction({
      email: customerEmail,
      password: testPassword,
      portal: "customer",
    });
    expect(customerLogin.success).toBe(true);
    if (customerLogin.success) {
      expect(customerLogin.data.summary.portalRole).toBe("customer");
    }
  });

  it("2. Seller registration creates submitted/pending showroom hidden from public storefront until admin verifies", async () => {
    await signOutAction();
    cookieStoreMap.clear();

    const sellerReg = await registerSellerAction({
      ownerName: "Vikram Deshpande",
      email: sellerEmail,
      phone: "+919822001122",
      shopName: `MVP Test Atelier ${runSuffix}`,
      legalName: "MVP Test Guild Pvt Ltd",
      locality: "Itwari, Nagpur",
      address: "Sarafa Bazaar Lane 4",
      password: testPassword,
    });

    expect(sellerReg.success).toBe(true);
    if (!sellerReg.success) return;

    createdShopId = sellerReg.data.shopId;
    createdShopSlug = sellerReg.data.shopSlug;

    const shopProfile = await db.profile.findFirst({ where: { email: sellerEmail } });
    expect(shopProfile).toBeTruthy();
    sellerUserId = shopProfile!.id;

    const shopRecord = await db.shop.findUnique({ where: { id: createdShopId } });
    expect(shopRecord?.verificationStatus).toBe("submitted");
    expect(shopRecord?.sellingStatus).toBe("pending");

    // Pending showroom must NOT be exposed publicly
    const publicShopRes = await getPublicShopBySlugAction(createdShopSlug);
    expect(publicShopRes.success).toBe(false);
  });

  it("3. Seller bulk CSV import, profile update, and private media gateway enforce visibility & tenant boundaries", async () => {
    await signOutAction();
    cookieStoreMap.clear();

    const sellerLogin = await signInWithPortalAction({
      email: sellerEmail,
      password: testPassword,
      portal: "seller",
    });
    expect(sellerLogin.success).toBe(true);

    const profileUpdate = await updateShopProfileAction(createdShopId, {
      description: "Bespoke Nagpur goldsmith craft studio verified in integration test.",
    });
    expect(profileUpdate.success).toBe(true);

    const branchCreate = await createShopBranchAction(createdShopId, {
      name: "Itwari Flagship Counter",
      address: "Sarafa Bazaar Lane 4",
      locality: "Itwari",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440002",
      contactPhone: "+919822001122",
      isPrimary: true,
    });
    expect(branchCreate.success).toBe(true);

    const csvPayload = [
      "title,categorySlug,sku,grossWeight,netWeight,status,availabilityStatus,purity,hallmark",
      `MVP Heritage Necklace,necklaces,MVP-NCK-${runSuffix},32.5,31.0,active,available,22K,BIS 916`,
      `MVP Draft Solitaire Ring,rings,MVP-RNG-${runSuffix},4.8,4.2,draft,made_to_order,18K,BIS 750`,
    ].join("\n");

    const importRes = await executeBulkCatalogueImportAction(createdShopId, csvPayload);
    expect(importRes.success).toBe(true);
    if (!importRes.success) return;

    expect(importRes.data.importedCount).toBe(2);
    activeProductId = importRes.data.createdProductIds[0];
    draftProductId = importRes.data.createdProductIds[1];

    // Even 'active' products in a 'pending' showroom must NOT appear publicly
    const hiddenActiveRes = await getPublicProductByIdAction(activeProductId);
    expect(hiddenActiveRes.success).toBe(false);

    // Upload private PNG image to activeProductId (inside still-pending showroom)
    const fd = new FormData();
    const file = new File([VALID_PNG_BYTES], "necklace-primary.png", { type: "image/png" });
    fd.set("file", file);
    fd.set("altText", "MVP Necklace Photo");
    fd.set("isPrimary", "true");

    const uploadRes = await uploadProductImageAction(createdShopId, activeProductId, fd);
    expect(uploadRes.success).toBe(true);
    if (!uploadRes.success) return;

    expect(uploadRes.data.storagePath.startsWith("/api/media/")).toBe(true);
    uploadedStorageObjectPath = uploadRes.data.storagePath.replace(/^\/api\/media\//, "");

    // Attach second image and verify atomic primary swap
    const attachSecond = await attachProductImageAction(createdShopId, activeProductId, {
      storagePath: "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=900&q=80",
      altText: "Secondary gallery angle",
      sortOrder: 1,
      isPrimary: false,
    });
    expect(attachSecond.success).toBe(true);
    if (attachSecond.success) {
      const swapRes = await setPrimaryProductImageAction(createdShopId, activeProductId, attachSecond.data.id);
      expect(swapRes.success).toBe(true);
    }
    // Restore uploaded PNG as primary
    const restorePrimary = await setPrimaryProductImageAction(createdShopId, activeProductId, uploadRes.data.id);
    expect(restorePrimary.success).toBe(true);

    const mediaSegments = uploadedStorageObjectPath.split("/");
    const mediaReq = new NextRequest(`http://127.0.0.1:3000/api/media/${uploadedStorageObjectPath}`);

    // Shop owner CAN fetch non-public showroom media (200 OK, private no-store)
    const ownerMediaRes = await getMediaRoute(mediaReq, {
      params: Promise.resolve({ path: mediaSegments }),
    });
    expect(ownerMediaRes.status).toBe(200);
    expect(ownerMediaRes.headers.get("Content-Type")).toBe("image/png");
    expect(ownerMediaRes.headers.get("Cache-Control")).toContain("private");

    // Unauthenticated client MUST receive 401 while showroom is pending
    cookieStoreMap.clear();
    const unauthMediaRes = await getMediaRoute(mediaReq, {
      params: Promise.resolve({ path: mediaSegments }),
    });
    expect(unauthMediaRes.status).toBe(401);

    // Unrelated authenticated customer MUST receive 403 while showroom is pending
    await signInWithPortalAction({
      email: customerEmail,
      password: testPassword,
      portal: "customer",
    });
    const nonMemberMediaRes = await getMediaRoute(mediaReq, {
      params: Promise.resolve({ path: mediaSegments }),
    });
    expect(nonMemberMediaRes.status).toBe(403);
  });

  it("4. Admin verification unlocks public storefront & public media, and non-admins cannot verify or moderate", async () => {
    // Customer currently signed in -> must be rejected by Admin verifyShopAction
    const forbiddenVerify = await verifyShopAction(createdShopId, "verified", "Customer privilege bypass attempt");
    expect(forbiddenVerify.success).toBe(false);
    if (!forbiddenVerify.success) {
      expect(forbiddenVerify.error.code).toBe("FORBIDDEN");
    }

    await signOutAction();
    cookieStoreMap.clear();

    const adminLogin = await signInWithPortalAction({
      email: adminEmail,
      password: testPassword,
      portal: "admin",
    });
    expect(adminLogin.success).toBe(true);

    const verifyRes = await verifyShopAction(createdShopId, "verified", "Approved during automated MVP verification");
    expect(verifyRes.success).toBe(true);
    if (verifyRes.success) {
      expect(verifyRes.data.verificationStatus).toBe("verified");
      expect(verifyRes.data.sellingStatus).toBe("active");
    }

    // Verified showroom and its active product are now publicly discoverable
    const publicShopRes = await getPublicShopBySlugAction(createdShopSlug);
    expect(publicShopRes.success).toBe(true);
    const publicProductRes = await getPublicProductByIdAction(activeProductId);
    expect(publicProductRes.success).toBe(true);

    // Unauthenticated media request for ACTIVE product in ACTIVE showroom now succeeds (200)
    cookieStoreMap.clear();
    const mediaSegments = uploadedStorageObjectPath.split("/");
    const mediaReq = new NextRequest(`http://127.0.0.1:3000/api/media/${uploadedStorageObjectPath}`);
    const publicMediaRes = await getMediaRoute(mediaReq, {
      params: Promise.resolve({ path: mediaSegments }),
    });
    expect(publicMediaRes.status).toBe(200);

    // Admin product moderation creates immutable audit entry
    await signInWithPortalAction({ email: adminEmail, password: testPassword, portal: "admin" });
    const modRes = await moderateProductAction(draftProductId, "draft", "Verified draft stays non-public");
    expect(modRes.success).toBe(true);
  });

  it("5. Customer enquiry submission and jeweller quotation response persist end-to-end with cross-role isolation", async () => {
    await signOutAction();
    cookieStoreMap.clear();

    // Sign in as customer & submit enquiry
    const custLogin = await signInWithPortalAction({
      email: customerEmail,
      password: testPassword,
      portal: "customer",
    });
    expect(custLogin.success).toBe(true);

    const submitRes = await submitEnquiryAction({
      shopId: createdShopId,
      productId: activeProductId,
      customerName: "Aarohi Kulkarni",
      customerEmail,
      customerPhone: "+919876543210",
      enquiryType: "product_enquiry",
      message: "Please confirm making charges and showroom viewing availability for Friday.",
    });
    expect(submitRes.success).toBe(true);
    if (!submitRes.success) return;

    createdEnquiryId = submitRes.data.id;

    // Customer lists their own enquiry history
    const custListBefore = await listCustomerEnquiriesAction();
    expect(custListBefore.success).toBe(true);
    if (custListBefore.success) {
      const ownEnq = custListBefore.data.find((e) => e.id === createdEnquiryId);
      expect(ownEnq?.status).toBe("pending");
    }

    // Customer must NOT be allowed to mutate jeweller enquiry status
    const customerTamperAttempt = await updateEnquiryStatusAction(
      createdShopId,
      createdEnquiryId,
      "quoted",
      "Unauthorized hijack"
    );
    expect(customerTamperAttempt.success).toBe(false);

    // Sign in as Showroom Owner -> inspect & update enquiry status with quotation note
    await signOutAction();
    cookieStoreMap.clear();
    const sellerLogin = await signInWithPortalAction({
      email: sellerEmail,
      password: testPassword,
      portal: "seller",
    });
    expect(sellerLogin.success).toBe(true);

    const shopListRes = await listShopEnquiriesAction(createdShopId);
    expect(shopListRes.success).toBe(true);
    if (shopListRes.success) {
      expect(shopListRes.data.some((e) => e.id === createdEnquiryId)).toBe(true);
    }

    const sellerQuoteRes = await updateEnquiryStatusAction(
      createdShopId,
      createdEnquiryId,
      "quoted",
      "Piece is available for Karatmeter viewing at Itwari showroom Fri 4 PM."
    );
    expect(sellerQuoteRes.success).toBe(true);
    if (sellerQuoteRes.success) {
      expect(sellerQuoteRes.data.status).toBe("quoted");
      expect(sellerQuoteRes.data.sellerResponse).toContain("Karatmeter viewing");
    }

    // Verify customer sees updated quoted response
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({
      email: customerEmail,
      password: testPassword,
      portal: "customer",
    });

    const custListAfter = await listCustomerEnquiriesAction();
    expect(custListAfter.success).toBe(true);
    if (custListAfter.success) {
      const updated = custListAfter.data.find((e) => e.id === createdEnquiryId);
      expect(updated?.status).toBe("quoted");
      expect(updated?.metadata?.sellerResponse).toContain("Karatmeter viewing");
    }
  });
});
