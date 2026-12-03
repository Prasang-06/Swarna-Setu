import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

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
import {
  archiveProductAction,
  attachProductImageAction,
  bulkProductLifecycleAction,
  createProductAction,
  deleteUnreferencedDraftAction,
  duplicateProductAction,
  executeBulkCatalogueImportAction,
  getPublicProductByIdAction,
  getShopCatalogueCapabilitiesAction,
  listPublicCatalogueAction,
  listShopProductsAction,
  removeProductImageAction,
  reorderProductImagesAction,
  restoreProductAction,
  transitionProductLifecycleAction,
  updateProductAction,
  uploadProductImageAction,
  validateBulkCatalogueImportAction,
} from "@/actions/catalogue";
import {
  adjustProductInventoryAction,
  getCatalogueInventoryPolicyAction,
  getProductInventoryDetailAction,
  listProductInventoryMovementsAction,
  listShopInventoryOverviewAction,
  transferBranchInventoryAction,
  updateCatalogueInventoryPolicyAction,
  updateProductInventorySettingsAction,
} from "@/actions/inventory";
import { moderateProductAction } from "@/actions/admin";
import {
  createShopBranchAction,
  deleteShopBranchAction,
  setShopBranchStatusAction,
} from "@/actions/branches";
import { submitEnquiryAction } from "@/actions/enquiries";
import { enterManualGoldRateAction, upsertProductPricingProfileAction } from "@/actions/pricing";
import { issueQuotationAction } from "@/actions/quotations";
import { recalculateProductsForRateScope } from "@/lib/pricing/recalculation-service";
import { cmpDec } from "@/lib/pricing/decimal";
import { DEFAULT_CATALOGUE_INVENTORY_POLICY } from "@/lib/inventory/policy";
import type { CatalogueInventoryPolicyConfig } from "@/lib/inventory/types";
import { GET as mediaRouteGET } from "@/app/api/media/[...path]/route";

const hasLiveDb = Boolean(process.env.DATABASE_URL);
const describeLive = hasLiveDb ? describe : describe.skip;

function mockSession(session: AppSession | null) {
  vi.mocked(getCurrentSession).mockResolvedValue(session);
}

// Valid 1x1 transparent PNG bytes (>= 12 bytes, satisfies magic-byte check)
const VALID_1X1_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64"
  )
);

describeLive("Module 05B: Product Catalogue Management & Inventory Architecture E2E Suite", () => {
  const cleanSuffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  const sellerAId = randomUUID();
  const sellerBId = randomUUID();
  const staffReadOnlyId = randomUUID();
  const staffPermittedId = randomUUID();
  const adminId = randomUUID();
  const customerId = randomUUID();

  let shopAId = "";
  let shopASlug = "";
  let shopBId = "";

  let branchA1Id = "";
  let branchA2Id = "";

  let staffReadOnlyMemId = "";
  let staffPermittedMemId = "";

  let ringCategoryId = "";
  let necklaceRootCategoryId = "";
  let saajCategoryId = "";

  let initialPolicy: CatalogueInventoryPolicyConfig = { ...DEFAULT_CATALOGUE_INVENTORY_POLICY };

  const createdRateIds: string[] = [];
  const uploadedStorageKeys: string[] = [];

  let sellerASession!: AppSession;
  let sellerBSession!: AppSession;
  let staffReadOnlySession!: AppSession;
  let staffPermittedSession!: AppSession;
  let adminSession!: AppSession;
  let customerSession!: AppSession;

  let lifecycleProductId = "";
  let isolatedSourceProductId = "";
  let trackedProductId = "";

  async function restoreInitialPolicy() {
    mockSession(adminSession);
    await updateCatalogueInventoryPolicyAction({
      lowStockThresholdDefault: initialPolicy.lowStockThresholdDefault,
      requireModerationBeforePublish: initialPolicy.requireModerationBeforePublish,
      requireCategoryForPublish: initialPolicy.requireCategoryForPublish,
      requireImageForPublish: initialPolicy.requireImageForPublish,
      allowPublicDisplayWhenOutOfStock: initialPolicy.allowPublicDisplayWhenOutOfStock,
      autoDeriveAvailabilityFromInventory: initialPolicy.autoDeriveAvailabilityFromInventory,
      reason: "Restore baseline catalogue inventory policy after automated E2E scenario",
    });
  }

  beforeAll(async () => {
    const users = [
      { id: sellerAId, email: `m05b.sellerA.${cleanSuffix}@example.com`, name: "05B Seller A" },
      { id: sellerBId, email: `m05b.sellerB.${cleanSuffix}@example.com`, name: "05B Seller B" },
      { id: staffReadOnlyId, email: `m05b.staffro.${cleanSuffix}@example.com`, name: "05B Staff RO" },
      { id: staffPermittedId, email: `m05b.staffrw.${cleanSuffix}@example.com`, name: "05B Staff RW" },
      { id: adminId, email: `m05b.admin.${cleanSuffix}@example.com`, name: "05B Admin" },
      { id: customerId, email: `m05b.customer.${cleanSuffix}@example.com`, name: "05B Customer" },
    ];

    for (const u of users) {
      await db.$executeRawUnsafe(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, created_at, updated_at)
         VALUES ('${u.id}', '${u.email}', '{}', now(), now())
         ON CONFLICT (id) DO NOTHING;`
      );
      await db.profile.upsert({
        where: { id: u.id },
        update: { displayName: u.name, email: u.email, accountStatus: "active" },
        create: { id: u.id, displayName: u.name, email: u.email, accountStatus: "active" },
      });
    }

    await db.platformRoleAssignment.createMany({
      data: [
        { userId: adminId, roleCode: "super_admin" },
        { userId: adminId, roleCode: "moderation_admin" },
      ],
      skipDuplicates: true,
    });

    shopASlug = `m05b-shop-a-${cleanSuffix}`;
    const shopA = await db.shop.create({
      data: {
        slug: shopASlug,
        displayName: "Aurivon 05B Showroom A",
        sellingStatus: "active",
        verificationStatus: "verified",
        locality: "Dharampeth, Nagpur",
      },
    });
    shopAId = shopA.id;

    const shopB = await db.shop.create({
      data: {
        slug: `m05b-shop-b-${cleanSuffix}`,
        displayName: "Aurivon 05B Showroom B",
        sellingStatus: "active",
        verificationStatus: "verified",
        locality: "Sitabuldi, Nagpur",
      },
    });
    shopBId = shopB.id;

    const memA = await db.shopMembership.create({
      data: { shopId: shopAId, userId: sellerAId, role: "owner", status: "active" },
    });
    const memB = await db.shopMembership.create({
      data: { shopId: shopBId, userId: sellerBId, role: "owner", status: "active" },
    });
    const memRo = await db.shopMembership.create({
      data: { shopId: shopAId, userId: staffReadOnlyId, role: "staff", status: "active" },
    });
    staffReadOnlyMemId = memRo.id;

    const memRw = await db.shopMembership.create({
      data: { shopId: shopAId, userId: staffPermittedId, role: "staff", status: "active" },
    });
    staffPermittedMemId = memRw.id;

    const grantPerms = await db.shopPermission.findMany({
      where: {
        code: {
          in: ["catalogue.create", "catalogue.update", "catalogue.import", "inventory.update"],
        },
      },
      select: { id: true, code: true },
    });
    for (const perm of grantPerms) {
      await db.shopMembershipPermission.upsert({
        where: {
          membershipId_permissionId: {
            membershipId: staffPermittedMemId,
            permissionId: perm.id,
          },
        },
        update: {},
        create: {
          membershipId: staffPermittedMemId,
          permissionId: perm.id,
          grantedBy: sellerAId,
        },
      });
    }

    const shopAMeta = {
      id: shopAId,
      slug: shopA.slug,
      displayName: shopA.displayName,
      verificationStatus: "verified",
      sellingStatus: "active",
    };

    sellerASession = {
      user: { id: sellerAId, email: users[0].email },
      profile: {
        id: sellerAId,
        displayName: users[0].name,
        email: users[0].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        { id: memA.id, shopId: shopAId, role: "owner", status: "active", shop: shopAMeta },
      ],
      platformRoles: [],
    };

    sellerBSession = {
      user: { id: sellerBId, email: users[1].email },
      profile: {
        id: sellerBId,
        displayName: users[1].name,
        email: users[1].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: memB.id,
          shopId: shopBId,
          role: "owner",
          status: "active",
          shop: {
            id: shopBId,
            slug: shopB.slug,
            displayName: shopB.displayName,
            verificationStatus: "verified",
            sellingStatus: "active",
          },
        },
      ],
      platformRoles: [],
    };

    staffReadOnlySession = {
      user: { id: staffReadOnlyId, email: users[2].email },
      profile: {
        id: staffReadOnlyId,
        displayName: users[2].name,
        email: users[2].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        { id: staffReadOnlyMemId, shopId: shopAId, role: "staff", status: "active", shop: shopAMeta },
      ],
      platformRoles: [],
    };

    staffPermittedSession = {
      user: { id: staffPermittedId, email: users[3].email },
      profile: {
        id: staffPermittedId,
        displayName: users[3].name,
        email: users[3].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: staffPermittedMemId,
          shopId: shopAId,
          role: "staff",
          status: "active",
          shop: shopAMeta,
        },
      ],
      platformRoles: [],
    };

    adminSession = {
      user: { id: adminId, email: users[4].email },
      profile: {
        id: adminId,
        displayName: users[4].name,
        email: users[4].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: ["super_admin", "moderation_admin"],
    };

    customerSession = {
      user: { id: customerId, email: users[5].email },
      profile: {
        id: customerId,
        displayName: users[5].name,
        email: users[5].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };

    // Snapshot baseline policy so tests ALWAYS leave seeded settings intact
    mockSession(adminSession);
    const policyRes = await getCatalogueInventoryPolicyAction();
    if (policyRes.success) {
      initialPolicy = { ...policyRes.data };
    }

    // Lookup seeded categories
    const cats = await db.category.findMany({
      where: { slug: { in: ["necklaces", "kolhapuri-saaj", "solitaire-ring", "rings"] } },
      select: { id: true, slug: true },
    });
    necklaceRootCategoryId = cats.find((c) => c.slug === "necklaces")?.id ?? "";
    saajCategoryId = cats.find((c) => c.slug === "kolhapuri-saaj")?.id ?? necklaceRootCategoryId;
    ringCategoryId =
      cats.find((c) => c.slug === "rings")?.id ??
      cats.find((c) => c.slug === "solitaire-ring")?.id ??
      saajCategoryId;

    // Create two showroom branches for Shop A
    mockSession(sellerASession);
    const b1Res = await createShopBranchAction(shopAId, {
      name: `Dharampeth Flagship ${cleanSuffix}`,
      address: "14 West High Court Rd, Dharampeth",
      locality: "Dharampeth",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440010",
      contactPhone: "+919823011100",
      isPrimary: true,
    });
    expect(b1Res.success).toBe(true);
    if (b1Res.success) branchA1Id = b1Res.data.branch.id;

    const b2Res = await createShopBranchAction(shopAId, {
      name: `Sadar Counter ${cleanSuffix}`,
      address: "28 Residency Rd, Sadar",
      locality: "Sadar",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440001",
      contactPhone: "+919823011101",
      isPrimary: false,
    });
    expect(b2Res.success).toBe(true);
    if (b2Res.success) branchA2Id = b2Res.data.branch.id;
  });

  afterAll(async () => {
    try {
      await restoreInitialPolicy().catch(() => {});

      if (uploadedStorageKeys.length > 0) {
        try {
          const supabaseAdmin = createAdminClient();
          await supabaseAdmin.storage.from("product-images").remove(uploadedStorageKeys);
        } catch {
          // Non-blocking storage cleanup
        }
      }

      const shopIds = [shopAId, shopBId].filter(Boolean);
      if (shopIds.length > 0) {
        await db.quotation.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.enquiry.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.productPriceSnapshot.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.productPricingProfile.deleteMany({ where: { shopId: { in: shopIds } } });

        // Products without immutable inventory_movements can be deleted cleanly
        await db.product.deleteMany({
          where: {
            shopId: { in: shopIds },
            inventoryMovements: { none: {} },
          },
        });

        // Products referenced by immutable inventory_movements are archived cleanly & stripped of SKU
        await db.product.updateMany({
          where: { shopId: { in: shopIds } },
          data: {
            status: "archived",
            sku: null,
            availabilityStatus: "unavailable",
          },
        });

        await db.shopMembershipPermission.deleteMany({
          where: { membership: { shopId: { in: shopIds } } },
        });
        await db.shopMembership.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shop.updateMany({
          where: { id: { in: shopIds } },
          data: { sellingStatus: "suspended", verificationStatus: "rejected" },
        });

        await db.shopBranch.deleteMany({
          where: {
            shopId: { in: shopIds },
            inventoryItems: { none: {} },
            inventoryMovements: { none: {} },
          },
        });
        await db.shopBranch.updateMany({
          where: { shopId: { in: shopIds } },
          data: { status: "inactive", isPrimary: false },
        });
      }

      if (createdRateIds.length > 0) {
        await db.productPriceSnapshot.deleteMany({ where: { rateRecordId: { in: createdRateIds } } });
        await db.goldRateRecord.deleteMany({ where: { id: { in: createdRateIds } } });
        await recalculateProductsForRateScope(db, { metalType: "gold", purityCode: "916" });
      }

      const userIds = [
        sellerAId,
        sellerBId,
        staffReadOnlyId,
        staffPermittedId,
        adminId,
        customerId,
      ];
      await db.platformRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
      await db.profile.updateMany({
        where: { id: { in: userIds } },
        data: { accountStatus: "suspended" },
      });
    } catch (err) {
      console.error("Module 05B E2E cleanup warning:", err);
    }
  });

  it("1. Enforces 6-state product lifecycle, admin moderation, restore, and safe draft deletion", async () => {
    mockSession(sellerASession);

    const createDraft = await createProductAction(shopAId, {
      title: `Lifecycle Kundan Necklace ${cleanSuffix}`,
      categoryId: saajCategoryId,
      grossWeight: 32.0,
      netWeight: 29.5,
      status: "draft",
      stockMode: "standard",
      attributeValues: {
        metal_type: "Gold",
        purity: "22K",
        finish: "Antique",
        design_style: "Maharashtrian Heritage",
      },
    });
    expect(createDraft.success).toBe(true);
    if (!createDraft.success) return;
    lifecycleProductId = createDraft.data.id;
    expect(createDraft.data.status).toBe("draft");

    // Seller cannot self-reject
    const selfReject = await transitionProductLifecycleAction(shopAId, lifecycleProductId, {
      nextStatus: "rejected",
      reason: "Attempt self reject",
    });
    expect(selfReject.success).toBe(false);

    // Submit for review
    const submitReview = await transitionProductLifecycleAction(shopAId, lifecycleProductId, {
      nextStatus: "pending_review",
      reason: "Ready for moderation check",
    });
    expect(submitReview.success).toBe(true);
    if (submitReview.success) {
      expect(submitReview.data.status).toBe("pending_review");
      expect(submitReview.data.submittedForReviewAt).not.toBeNull();
    }

    // Admin rejection requires >= 3 char reason
    mockSession(adminSession);
    const shortReject = await moderateProductAction(lifecycleProductId, "rejected", "no");
    expect(shortReject.success).toBe(false);
    if (!shortReject.success) expect(shortReject.error.code).toBe("VALIDATION_FAILED");

    const validReject = await moderateProductAction(
      lifecycleProductId,
      "rejected",
      "Hallmark stamp unclear in submitted notes"
    );
    expect(validReject.success).toBe(true);
    if (validReject.success) {
      expect(validReject.data.status).toBe("rejected");
      expect(validReject.data.statusReason).toContain("Hallmark stamp");
    }

    // Seller cannot jump directly from rejected -> active
    mockSession(sellerASession);
    const directPublishFromRejected = await transitionProductLifecycleAction(
      shopAId,
      lifecycleProductId,
      { nextStatus: "active" }
    );
    expect(directPublishFromRejected.success).toBe(false);
    if (!directPublishFromRejected.success) {
      expect(directPublishFromRejected.error.code).toBe("CONFLICT");
    }

    // Seller moves rejected -> draft -> pending_review -> admin approves -> seller pauses -> archives -> restores
    const backToDraft = await transitionProductLifecycleAction(shopAId, lifecycleProductId, {
      nextStatus: "draft",
    });
    expect(backToDraft.success).toBe(true);

    await transitionProductLifecycleAction(shopAId, lifecycleProductId, {
      nextStatus: "pending_review",
    });

    mockSession(adminSession);
    const approve = await moderateProductAction(lifecycleProductId, "active", "Verified listing");
    expect(approve.success).toBe(true);

    mockSession(sellerASession);
    const pauseRes = await transitionProductLifecycleAction(shopAId, lifecycleProductId, {
      nextStatus: "inactive",
      reason: "Temporary vault audit",
    });
    expect(pauseRes.success).toBe(true);
    if (pauseRes.success) {
      expect(pauseRes.data.status).toBe("inactive");
      expect(pauseRes.data.inactiveAt).not.toBeNull();
    }

    const archiveRes = await archiveProductAction(shopAId, lifecycleProductId, "Seasonal retire");
    expect(archiveRes.success).toBe(true);
    if (archiveRes.success) {
      expect(archiveRes.data.status).toBe("archived");
      expect(archiveRes.data.archivedAt).not.toBeNull();
    }

    // Cannot go directly from archived -> active
    const directActiveFromArchive = await transitionProductLifecycleAction(shopAId, lifecycleProductId, {
      nextStatus: "active",
    });
    expect(directActiveFromArchive.success).toBe(false);

    // Safe restore from archived -> draft succeeds
    const restored = await restoreProductAction(shopAId, lifecycleProductId, "draft");
    expect(restored.success).toBe(true);
    if (restored.success) {
      expect(restored.data.status).toBe("draft");
      expect(restored.data.archivedAt).toBeNull();
    }

    // Safe delete: succeeds for unreferenced draft, fails for non-draft & referenced draft
    const disposable = await createProductAction(shopAId, {
      title: `Disposable Draft ${cleanSuffix}`,
      status: "draft",
    });
    expect(disposable.success).toBe(true);
    if (disposable.success) {
      const delOk = await deleteUnreferencedDraftAction(shopAId, disposable.data.id);
      expect(delOk.success).toBe(true);
    }

    // Referenced draft with an enquiry cannot be deleted
    const refDraft = await createProductAction(shopAId, {
      title: `Referenced Draft ${cleanSuffix}`,
      status: "draft",
      categoryId: ringCategoryId,
    });
    expect(refDraft.success).toBe(true);
    if (refDraft.success) {
      mockSession(customerSession);
      await db.enquiry.create({
        data: {
          referenceNumber: `ENQ-TEST-${cleanSuffix.slice(0, 6).toUpperCase()}`,
          shopId: shopAId,
          productId: refDraft.data.id,
          customerName: "Historical Enquirer",
          customerEmail: `hist.${cleanSuffix}@example.com`,
          message: "Is this available soon?",
          enquiryType: "product_enquiry",
        },
      });
      mockSession(sellerASession);
      const delReferenced = await deleteUnreferencedDraftAction(shopAId, refDraft.data.id);
      expect(delReferenced.success).toBe(false);
      if (!delReferenced.success) expect(delReferenced.error.code).toBe("CONFLICT");
    }
  });

  it("2. Enforces configurable publication gates (moderation, category, image) and out-of-stock visibility", async () => {
    try {
      mockSession(adminSession);
      const strictSet = await updateCatalogueInventoryPolicyAction({
        lowStockThresholdDefault: 2,
        requireModerationBeforePublish: true,
        requireCategoryForPublish: true,
        requireImageForPublish: true,
        allowPublicDisplayWhenOutOfStock: false,
        autoDeriveAvailabilityFromInventory: true,
        reason: "Test strict publication gates and out-of-stock suppression",
      });
      expect(strictSet.success).toBe(true);

      // Seller tries to create directly active without category/image while moderation required -> fails
      mockSession(sellerASession);
      const blockedCreate = await createProductAction(shopAId, {
        title: `Gate Blocked Piece ${cleanSuffix}`,
        status: "active",
      });
      expect(blockedCreate.success).toBe(false);

      // Create draft without category or image -> submit for review
      const gatedDraft = await createProductAction(shopAId, {
        title: `Gated Item ${cleanSuffix}`,
        status: "draft",
      });
      expect(gatedDraft.success).toBe(true);
      if (!gatedDraft.success) return;
      const gatedId = gatedDraft.data.id;

      // Submit to pending_review; Admin cannot approve while category & image missing
      await transitionProductLifecycleAction(shopAId, gatedId, { nextStatus: "pending_review" });
      mockSession(adminSession);
      const adminGateFail = await moderateProductAction(gatedId, "active", "Approve attempt");
      expect(adminGateFail.success).toBe(false);
      if (!adminGateFail.success) {
        const codes = adminGateFail.error.details?.map((i) => i.code) ?? [];
        expect(codes).toContain("CATEGORY_REQUIRED_FOR_PUBLISH");
        expect(codes).toContain("IMAGE_REQUIRED_FOR_PUBLISH");
      }

      // Attach category + allowlisted HTTPS image -> Admin approval succeeds
      mockSession(sellerASession);
      await updateProductAction(shopAId, gatedId, {
        categoryId: ringCategoryId,
        availabilityStatus: "out_of_stock",
        attributeValues: { metal_type: "Gold", purity: "22K" },
      });
      await attachProductImageAction(shopAId, gatedId, {
        storagePath: "https://images.unsplash.com/photo-1611652022419-a9419f74343d?w=640",
        sortOrder: 0,
        isPrimary: true,
      });

      mockSession(adminSession);
      const adminApprove = await moderateProductAction(gatedId, "active", "Meets all gates");
      expect(adminApprove.success).toBe(true);

      // Because allowPublicDisplayWhenOutOfStock is false & status is out_of_stock -> hidden from public
      mockSession(null);
      const hiddenOutOfStock = await getPublicProductByIdAction(gatedId);
      expect(hiddenOutOfStock.success).toBe(false);

      // Toggle allowPublicDisplayWhenOutOfStock = true -> becomes visible publicly
      mockSession(adminSession);
      await updateCatalogueInventoryPolicyAction({
        lowStockThresholdDefault: 2,
        requireModerationBeforePublish: false,
        requireCategoryForPublish: false,
        requireImageForPublish: false,
        allowPublicDisplayWhenOutOfStock: true,
        autoDeriveAvailabilityFromInventory: true,
        reason: "Re-allow public out-of-stock catalogue visibility",
      });

      mockSession(null);
      const visibleOutOfStock = await getPublicProductByIdAction(gatedId);
      expect(visibleOutOfStock.success).toBe(true);
    } finally {
      await restoreInitialPolicy();
    }
  });

  it("3. Enforces shop-scoped normalized SKU uniqueness while allowing same SKU across separate showrooms", async () => {
    const sharedSku = `ss-ngp-${cleanSuffix}`;
    mockSession(sellerASession);
    const p1 = await createProductAction(shopAId, {
      title: `SKU Master Ring A ${cleanSuffix}`,
      sku: `  ${sharedSku} `,
      status: "draft",
    });
    expect(p1.success).toBe(true);
    if (p1.success) {
      expect(p1.data.sku).toBe(sharedSku.toUpperCase());
    }

    // Same shop + different case/whitespace -> CONFLICT / DUPLICATE_SKU
    const dupSameShop = await createProductAction(shopAId, {
      title: `Duplicate SKU Ring A ${cleanSuffix}`,
      sku: sharedSku.toUpperCase(),
      status: "draft",
    });
    expect(dupSameShop.success).toBe(false);
    if (!dupSameShop.success) {
      expect(dupSameShop.error.code).toBe("CONFLICT");
    }

    // Separate showroom Shop B -> identical normalized SKU is allowed
    mockSession(sellerBSession);
    const pShopB = await createProductAction(shopBId, {
      title: `Shop B Own SKU Piece ${cleanSuffix}`,
      sku: sharedSku.toUpperCase(),
      status: "draft",
    });
    expect(pShopB.success).toBe(true);
    if (pShopB.success) {
      expect(pShopB.data.sku).toBe(sharedSku.toUpperCase());
    }
  });

  it("4. Duplicates listings cleanly into new draft while strictly isolating pricing, quotes, enquiries & stock", async () => {
    // Seed a valid 916 gold benchmark rate if needed
    const existing916 = await db.goldRateRecord.findFirst({
      where: { metalType: "gold", purityCode: "916", validationStatus: "valid" },
    });
    if (!existing916) {
      mockSession(adminSession);
      const rateRes = await enterManualGoldRateAction({
        metalType: "gold",
        purityCode: "916",
        rateType: "SPOT",
        originalValue: "76500",
        originalUnit: "10g",
        effectiveDate: "2026-11-05",
        marketSessionLabel: "05B Isolation Test Rate",
        isHolidayOrWeekend: false,
        notes: "Fallback 916 rate for 05B isolation testing",
      });
      expect(rateRes.success).toBe(true);
      if (rateRes.success) createdRateIds.push(rateRes.data.rate.id);
    }

    mockSession(sellerASession);
    const srcRes = await createProductAction(shopAId, {
      title: `Heritage Saaj Master ${cleanSuffix}`,
      sku: `ISOL-${cleanSuffix}`,
      categoryId: saajCategoryId,
      grossWeight: 28.0,
      netWeight: 26.0,
      status: "active",
      stockMode: "standard",
      attributeValues: {
        metal_type: "Gold",
        purity: "22K",
        finish: "Antique",
        design_style: "Maharashtrian Heritage",
      },
    });
    expect(srcRes.success).toBe(true);
    if (!srcRes.success) return;
    isolatedSourceProductId = srcRes.data.id;

    await attachProductImageAction(shopAId, isolatedSourceProductId, {
      storagePath: "https://images.unsplash.com/photo-1611652022419-a9419f74343d?w=800",
      isPrimary: true,
      sortOrder: 0,
    });

    // Attach stock, pricing profile + snapshot, enquiry, and formal quotation to source product
    await adjustProductInventoryAction(shopAId, isolatedSourceProductId, {
      branchId: branchA1Id,
      action: "restock",
      quantity: 4,
      reason: "Initial vault stock for duplication isolation check",
    });

    const priceSave = await upsertProductPricingProfileAction(shopAId, isolatedSourceProductId, {
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      metalFinishNote: "Temple Matte",
      netMetalWeight: "26.000",
      makingChargeType: "percentage",
      makingChargeValue: "14",
      wastageType: "none",
      wastageValue: "0",
      stoneValue: "0",
      otherCharges: "0",
      preferredRateType: "PLATFORM_DEFAULT",
      localPremiumPerGram: "0",
      isPricingActive: true,
    });
    expect(priceSave.success).toBe(true);

    mockSession(customerSession);
    const enqRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: isolatedSourceProductId,
      enquiryType: "product_enquiry",
      customerName: "05B Isolation Buyer",
      customerEmail: customerSession.user.email!,
      message: "Need quotation for bridal purchase.",
    });
    expect(enqRes.success).toBe(true);
    if (!enqRes.success) return;

    mockSession(sellerASession);
    const quoteRes = await issueQuotationAction(shopAId, {
      enquiryId: enqRes.data.id,
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "26.000",
      makingChargeType: "percentage",
      makingChargeValue: "14",
      wastageType: "none",
      wastageValue: "0",
      stoneValue: "0",
      otherCharges: "0",
      localPremiumPerGram: "0",
      validityHours: 24,
      allowStaleRateOverride: true,
    });
    expect(quoteRes.success).toBe(true);

    const dupRes = await duplicateProductAction(shopAId, isolatedSourceProductId, {
      copyImages: true,
    });
    expect(dupRes.success).toBe(true);
    if (!dupRes.success) return;

    const dupId = dupRes.data.id;
    expect(dupId).not.toBe(isolatedSourceProductId);
    expect(dupRes.data.status).toBe("draft");
    expect(dupRes.data.sku).toBe(`ISOL-${cleanSuffix}-COPY`.toUpperCase());
    expect(dupRes.data.categoryId).toBe(saajCategoryId);
    expect(dupRes.data.images?.length).toBe(1);
    expect(dupRes.data.typedAttributes?.find((a) => a.code === "purity")?.value).toBe("22K");

    // Verify ZERO copied pricing profile, price snapshots, quotations, enquiries, or stock records
    const [dupProfile, dupSnaps, dupQuotes, dupEnq, dupInv, dupMov] = await Promise.all([
      db.productPricingProfile.count({ where: { productId: dupId } }),
      db.productPriceSnapshot.count({ where: { productId: dupId } }),
      db.quotation.count({ where: { productId: dupId } }),
      db.enquiry.count({ where: { productId: dupId } }),
      db.productInventory.count({ where: { productId: dupId } }),
      db.inventoryMovement.count({ where: { productId: dupId } }),
    ]);
    expect(dupProfile).toBe(0);
    expect(dupSnaps).toBe(0);
    expect(dupQuotes).toBe(0);
    expect(dupEnq).toBe(0);
    expect(dupInv).toBe(0);
    expect(dupMov).toBe(0);
  });

  it("5. Handles bulk lifecycle transitions per-item safely and executes server-side filtered queries", async () => {
    mockSession(sellerBSession);
    const crossShopProd = await createProductAction(shopBId, {
      title: `Shop B Foreign Item ${cleanSuffix}`,
      status: "draft",
    });
    expect(crossShopProd.success).toBe(true);
    const crossShopId = crossShopProd.success ? crossShopProd.data.id : randomUUID();

    mockSession(sellerASession);
    const ownValid = await createProductAction(shopAId, {
      title: `Bulk Target Active ${cleanSuffix}`,
      categoryId: ringCategoryId,
      status: "draft",
      stockMode: "made_to_order",
    });
    const ownRejected = await createProductAction(shopAId, {
      title: `Bulk Blocked Rejected ${cleanSuffix}`,
      status: "draft",
    });
    expect(ownValid.success && ownRejected.success).toBe(true);
    if (!ownValid.success || !ownRejected.success) return;

    await db.product.update({
      where: { id: ownRejected.data.id },
      data: { status: "rejected", statusReason: "Mock rejected state for bulk test" },
    });

    const bulkRes = await bulkProductLifecycleAction(shopAId, {
      productIds: [ownValid.data.id, crossShopId, ownRejected.data.id],
      nextStatus: "active",
      reason: "Batch catalogue launch",
    });
    expect(bulkRes.success).toBe(true);
    if (bulkRes.success) {
      expect(bulkRes.data.succeededIds).toEqual([ownValid.data.id]);
      expect(bulkRes.data.failedItems).toHaveLength(2);
      expect(bulkRes.data.failedItems.map((f) => f.productId).sort()).toEqual(
        [crossShopId, ownRejected.data.id].sort()
      );
    }

    // Server-side search + root category rollover + non_tracked stockFilter + pagination
    const listFiltered = await listShopProductsAction(shopAId, {
      search: cleanSuffix,
      categoryId: necklaceRootCategoryId,
      includeDescendantCategories: true,
      page: 1,
      limit: 5,
    });
    expect(listFiltered.success).toBe(true);
    if (listFiltered.success) {
      expect(
        listFiltered.data.products.some((p) => p.id === isolatedSourceProductId)
      ).toBe(true);
    }

    const nonTrackedList = await listShopProductsAction(shopAId, {
      search: `Bulk Target Active ${cleanSuffix}`,
      stockFilter: "non_tracked",
    });
    expect(nonTrackedList.success).toBe(true);
    if (nonTrackedList.success) {
      expect(nonTrackedList.data.products.some((p) => p.id === ownValid.data.id)).toBe(true);
    }
  });

  it("6. Prevents concurrent overselling via row locking & serializes reservation hold/release states", async () => {
    mockSession(sellerASession);
    const createRes = await createProductAction(shopAId, {
      title: `Concurrency Vault Kada ${cleanSuffix}`,
      sku: `CONC-${cleanSuffix}`,
      status: "active",
      stockMode: "standard",
    });
    expect(createRes.success).toBe(true);
    if (!createRes.success) return;
    trackedProductId = createRes.data.id;

    // Restock 5 units into Unassigned Pool
    const initStock = await adjustProductInventoryAction(shopAId, trackedProductId, {
      branchId: null,
      action: "restock",
      quantity: 5,
      lowStockThreshold: 2,
      binLocation: "VAULT-POOL-1",
      reason: "Initial inventory count for concurrency validation",
    });
    expect(initStock.success).toBe(true);

    // Fire 4 concurrent reservation holds of 2 units each (total attempted = 8 against 5 available)
    const concurrentResults = await Promise.all([
      adjustProductInventoryAction(shopAId, trackedProductId, {
        branchId: null,
        action: "reservation_hold",
        quantity: 2,
        reason: "Parallel customer hold #1",
      }),
      adjustProductInventoryAction(shopAId, trackedProductId, {
        branchId: null,
        action: "reservation_hold",
        quantity: 2,
        reason: "Parallel customer hold #2",
      }),
      adjustProductInventoryAction(shopAId, trackedProductId, {
        branchId: null,
        action: "reservation_hold",
        quantity: 2,
        reason: "Parallel customer hold #3",
      }),
      adjustProductInventoryAction(shopAId, trackedProductId, {
        branchId: null,
        action: "reservation_hold",
        quantity: 2,
        reason: "Parallel customer hold #4",
      }),
    ]);

    const succeededHolds = concurrentResults.filter((r) => r.success);
    const rejectedHolds = concurrentResults.filter((r) => !r.success);
    expect(succeededHolds).toHaveLength(2);
    expect(rejectedHolds).toHaveLength(2);
    for (const errRes of rejectedHolds) {
      if (!errRes.success) expect(errRes.error.code).toBe("CONFLICT");
    }

    const detailAfterHolds = await getProductInventoryDetailAction(shopAId, trackedProductId);
    expect(detailAfterHolds.success).toBe(true);
    if (detailAfterHolds.success) {
      expect(detailAfterHolds.data.summary.totalOnHand).toBe(5);
      expect(detailAfterHolds.data.summary.totalReserved).toBe(4);
      expect(detailAfterHolds.data.summary.totalAvailable).toBe(1);
      expect(detailAfterHolds.data.summary.isLowStock).toBe(true);
      expect(detailAfterHolds.data.product.availabilityStatus).toBe("low_stock");
    }

    // Hold final remaining unit -> availability derives 'reserved'
    const fifthHold = await adjustProductInventoryAction(shopAId, trackedProductId, {
      branchId: null,
      action: "reservation_hold",
      quantity: 1,
      reason: "Hold last remaining available unit",
    });
    expect(fifthHold.success).toBe(true);
    if (fifthHold.success) {
      expect(fifthHold.data.availabilityStatus).toBe("reserved");
    }

    // Release 3 units -> 5 on_hand, 2 reserved, 3 available -> 'in_stock'
    const releaseRes = await adjustProductInventoryAction(shopAId, trackedProductId, {
      branchId: null,
      action: "reservation_release",
      quantity: 3,
      reason: "Release expired customer holds",
    });
    expect(releaseRes.success).toBe(true);
    if (releaseRes.success) {
      expect(releaseRes.data.item.quantityReserved).toBe(2);
      expect(releaseRes.data.item.quantityAvailable).toBe(3);
      expect(releaseRes.data.availabilityStatus).toBe("in_stock");
    }

    // Verify ledger mathematical consistency
    const movRes = await listProductInventoryMovementsAction(shopAId, trackedProductId, {
      limit: 50,
    });
    expect(movRes.success).toBe(true);
    if (movRes.success) {
      const netOnHand = movRes.data.reduce((acc, m) => acc + m.quantityDelta, 0);
      const netReserved = movRes.data.reduce((acc, m) => acc + m.reservedDelta, 0);
      expect(netOnHand).toBe(5);
      expect(netReserved).toBe(2);
    }
  });

  it("7. Enforces append-only movement ledger triggers, fail-closed RLS, and direct SQL mutation denial", async () => {
    const mov = await db.inventoryMovement.findFirstOrThrow({
      where: { productId: trackedProductId },
    });

    // Immutability trigger blocks UPDATE and DELETE even from privileged connection
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          `UPDATE public.inventory_movements SET quantity_delta = 999 WHERE id = '${mov.id}'::uuid;`
        );
      })
    ).rejects.toThrow(/append-only ledger/i);

    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          `DELETE FROM public.inventory_movements WHERE id = '${mov.id}'::uuid;`
        );
      })
    ).rejects.toThrow(/append-only ledger/i);

    // Anon role cannot read OR write product_inventory / inventory_movements directly
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE anon;`);
        await tx.$queryRawUnsafe(`SELECT * FROM public.product_inventory LIMIT 1;`);
      })
    ).rejects.toThrow(/permission denied/i);

    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE anon;`);
        await tx.$queryRawUnsafe(`SELECT * FROM public.inventory_movements LIMIT 1;`);
      })
    ).rejects.toThrow(/permission denied/i);

    // Authenticated Seller B cannot write Shop A inventory AND RLS hides Shop A stock rows
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated;`);
        await tx.$executeRawUnsafe(
          `SELECT set_config('request.jwt.claim.sub', '${sellerBId}', true);`
        );
        await tx.$executeRawUnsafe(
          `UPDATE public.product_inventory SET quantity_on_hand = 999 WHERE shop_id = '${shopAId}'::uuid;`
        );
      })
    ).rejects.toThrow(/permission denied/i);

    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated;`);
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claim.sub', '${sellerBId}', true);`
      );
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '${JSON.stringify({ sub: sellerBId, role: "authenticated" })}', true);`
      );
      const foreignInvRows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.product_inventory WHERE shop_id = '${shopAId}'::uuid;`
      );
      const foreignMovRows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.inventory_movements WHERE shop_id = '${shopAId}'::uuid;`
      );
      expect(foreignInvRows).toHaveLength(0);
      expect(foreignMovRows).toHaveLength(0);
    });

    // Public SQL projection exposes active item WITHOUT stock count fields
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE anon;`);
      const pubRows = await tx.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT * FROM public.public_catalogue_items WHERE id = '${trackedProductId}'::uuid;`
      );
      expect(pubRows).toHaveLength(1);
      expect("quantity_on_hand" in pubRows[0]).toBe(false);
    });
  });

  it("8. Integrates branch transfers, blocks restock/transfer-in on inactive branches, and blocks deleting referenced branches", async () => {
    mockSession(sellerASession);

    // Transfer 2 unreserved units from Unassigned Pool (5 on_hand, 2 reserved -> 3 available) to branchA1 and 1 unit to branchA2
    const tr1 = await transferBranchInventoryAction(shopAId, trackedProductId, {
      fromBranchId: null,
      toBranchId: branchA1Id,
      quantity: 2,
      referenceCode: "TRF-FLAGSHIP-1",
      reason: "Allocate to flagship counter display",
    });
    expect(tr1.success).toBe(true);

    const tr2 = await transferBranchInventoryAction(shopAId, trackedProductId, {
      fromBranchId: null,
      toBranchId: branchA2Id,
      quantity: 1,
      referenceCode: "TRF-SADAR-1",
      reason: "Allocate to Sadar counter display",
    });
    expect(tr2.success).toBe(true);

    // Deactivate Sadar branch (branchA2); Flagship branchA1 remains active Primary
    const deactRes = await setShopBranchStatusAction(shopAId, branchA2Id, {
      isActive: false,
      reason: "Temporary counter renovation",
    });
    expect(deactRes.success).toBe(true);

    // Restocking INTO inactive branchA2 must fail cleanly
    const restockInactive = await adjustProductInventoryAction(shopAId, trackedProductId, {
      branchId: branchA2Id,
      action: "restock",
      quantity: 3,
      reason: "Attempt restock into closed counter",
    });
    expect(restockInactive.success).toBe(false);
    if (!restockInactive.success) {
      expect(restockInactive.error.code).toBe("CONFLICT");
      expect(restockInactive.error.details?.[0]?.code).toBe("INACTIVE_BRANCH_FORBIDDEN");
    }

    // Transferring INTO inactive branchA2 must fail cleanly
    const transferInInactive = await transferBranchInventoryAction(shopAId, trackedProductId, {
      fromBranchId: branchA1Id,
      toBranchId: branchA2Id,
      quantity: 1,
      reason: "Attempt transfer into inactive counter",
    });
    expect(transferInInactive.success).toBe(false);
    if (!transferInInactive.success) {
      expect(transferInInactive.error.code).toBe("CONFLICT");
    }

    // Evacuating/transferring OUT OF inactive branchA2 to active branchA1 succeeds cleanly
    const evacuateRes = await transferBranchInventoryAction(shopAId, trackedProductId, {
      fromBranchId: branchA2Id,
      toBranchId: branchA1Id,
      quantity: 1,
      reason: "Reclaim stock from inactive counter to Flagship",
    });
    expect(evacuateRes.success).toBe(true);

    // Deleting branchA2 is permanently blocked because inventory records reference it
    const deleteBlocked = await deleteShopBranchAction(shopAId, branchA2Id);
    expect(deleteBlocked.success).toBe(false);
    if (!deleteBlocked.success) {
      expect(deleteBlocked.error.code).toBe("CONFLICT");
    }

    // Inventory overview filters accurately
    const overview = await listShopInventoryOverviewAction(shopAId, {
      search: `CONC-${cleanSuffix}`,
    });
    expect(overview.success).toBe(true);
    if (overview.success) {
      const row = overview.data.items.find((i) => i.productId === trackedProductId);
      expect(row?.totalOnHand).toBe(5);
      expect(row?.totalReserved).toBe(2);
      expect(row?.totalAvailable).toBe(3);
    }
  });

  it("9. Preserves Gold Rate Pricing Engine snapshots & immutable Quotations across all stock & lifecycle mutations", async () => {
    const profileBefore = await db.productPricingProfile.findUniqueOrThrow({
      where: { productId: isolatedSourceProductId },
    });
    const snapBefore = await db.productPriceSnapshot.findFirstOrThrow({
      where: { productId: isolatedSourceProductId, isCurrent: true },
    });
    const quoteBefore = await db.quotation.findFirstOrThrow({
      where: { productId: isolatedSourceProductId },
    });

    mockSession(sellerASession);
    await adjustProductInventoryAction(shopAId, isolatedSourceProductId, {
      branchId: branchA1Id,
      action: "restock",
      quantity: 3,
      reason: "Restock additional pieces after showroom inspection",
    });
    await transferBranchInventoryAction(shopAId, isolatedSourceProductId, {
      fromBranchId: branchA1Id,
      toBranchId: null,
      quantity: 2,
      reason: "Move partial stock to main pool",
    });
    await updateProductInventorySettingsAction(shopAId, isolatedSourceProductId, {
      stockMode: "made_to_order",
      reason: "Temporarily switch to artisan made-to-order",
    });
    await updateProductInventorySettingsAction(shopAId, isolatedSourceProductId, {
      stockMode: "standard",
      reason: "Switch back to tracked showroom inventory",
    });
    await archiveProductAction(shopAId, isolatedSourceProductId, "Archive pricing check");
    await restoreProductAction(shopAId, isolatedSourceProductId, "draft");

    const profileAfter = await db.productPricingProfile.findUniqueOrThrow({
      where: { productId: isolatedSourceProductId },
    });
    const snapAfter = await db.productPriceSnapshot.findFirstOrThrow({
      where: { productId: isolatedSourceProductId, isCurrent: true },
    });
    const quoteAfter = await db.quotation.findFirstOrThrow({
      where: { productId: isolatedSourceProductId },
    });

    expect(profileAfter.updatedAt.getTime()).toBe(profileBefore.updatedAt.getTime());
    expect(profileAfter.makingChargeValue.toString()).toBe(profileBefore.makingChargeValue.toString());
    expect(cmpDec(String(snapAfter.estimatedTotal), String(snapBefore.estimatedTotal))).toBe(0);
    expect(cmpDec(String(quoteAfter.adjustedTotal), String(quoteBefore.adjustedTotal))).toBe(0);
  });

  it("10. Executes CSV bulk import validation & atomic commit without touching stock counts", async () => {
    mockSession(sellerASession);
    const existingSku = `ISOL-${cleanSuffix}`;
    const csvWithDup = [
      "title,sku,grossWeight,netWeight,stockMode,status,purity,metalType",
      `Imported Mangalsutra,${existingSku},18.0,17.0,standard,draft,22K,Gold`,
      `Valid Imported Jhumka,CSV-${cleanSuffix}-1,14.5,14.0,made_to_order,draft,22K,Gold`,
    ].join("\n");

    const preview = await validateBulkCatalogueImportAction(shopAId, csvWithDup);
    expect(preview.success).toBe(true);
    if (preview.success) {
      expect(preview.data.validCount).toBe(1);
      expect(preview.data.errorCount).toBe(1);
      expect(preview.data.rowErrors[0].error).toMatch(/already exists in showroom/i);
    }

    const cleanCsv = [
      "title,sku,grossWeight,netWeight,stockMode,status,purity,metalType",
      `CSV Tracked Chain,CSV-${cleanSuffix}-A,22.0,22.0,standard,draft,22K,Gold`,
      `CSV Bespoke Kada,CSV-${cleanSuffix}-B,35.0,33.5,custom_order,draft,22K,Gold`,
    ].join("\n");

    const commitRes = await executeBulkCatalogueImportAction(shopAId, cleanCsv);
    expect(commitRes.success).toBe(true);
    if (!commitRes.success) return;

    expect(commitRes.data.importedCount).toBe(2);
    expect(commitRes.data.createdProductIds).toHaveLength(2);

    const invCount = await db.productInventory.count({
      where: { productId: { in: commitRes.data.createdProductIds } },
    });
    const movCount = await db.inventoryMovement.count({
      where: { productId: { in: commitRes.data.createdProductIds } },
    });
    expect(invCount).toBe(0);
    expect(movCount).toBe(0);
  });

  it("11. Enforces delegated staff RBAC, gallery image ordering, and /api/media fail-closed security", async () => {
    // 1. Read-only staff sees read capability only, hides sellerPricing, blocked on writes
    mockSession(staffReadOnlySession);
    const roCaps = await getShopCatalogueCapabilitiesAction(shopAId);
    expect(roCaps.success).toBe(true);
    if (roCaps.success) {
      expect(roCaps.data.canRead).toBe(true);
      expect(roCaps.data.canReadInventory).toBe(true);
      expect(roCaps.data.canCreate).toBe(false);
      expect(roCaps.data.canUpdate).toBe(false);
      expect(roCaps.data.canUpdateInventory).toBe(false);
      expect(roCaps.data.canReadPricing).toBe(false);
    }

    const roList = await listShopProductsAction(shopAId, {
      search: `ISOL-${cleanSuffix}`,
    });
    expect(roList.success).toBe(true);
    if (roList.success) {
      const target = roList.data.products.find((p) => p.id === isolatedSourceProductId);
      expect(target).toBeDefined();
      expect(target?.sellerPricing).toBeUndefined();
    }

    const roCreate = await createProductAction(shopAId, {
      title: "Unauthorized Staff Draft",
      status: "draft",
    });
    expect(roCreate.success).toBe(false);
    if (!roCreate.success) expect(roCreate.error.code).toBe("FORBIDDEN");

    const roAdjust = await adjustProductInventoryAction(shopAId, trackedProductId, {
      branchId: null,
      action: "restock",
      quantity: 1,
      reason: "Unauthorized adjust attempt",
    });
    expect(roAdjust.success).toBe(false);
    if (!roAdjust.success) expect(roAdjust.error.code).toBe("FORBIDDEN");

    // 2. Staff WITH explicit grants creates a draft listing, uploads private PNG, attaches & reorders images
    mockSession(staffPermittedSession);
    const rwCaps = await getShopCatalogueCapabilitiesAction(shopAId);
    expect(rwCaps.success).toBe(true);
    if (rwCaps.success) {
      expect(rwCaps.data.canCreate).toBe(true);
      expect(rwCaps.data.canUpdate).toBe(true);
      expect(rwCaps.data.canImport).toBe(true);
      expect(rwCaps.data.canUpdateInventory).toBe(true);
      expect(rwCaps.data.canArchive).toBe(false);
    }

    const rwDraftRes = await createProductAction(shopAId, {
      title: `Media & RBAC Ring ${cleanSuffix}`,
      categoryId: ringCategoryId,
      status: "draft",
      stockMode: "standard",
      attributeValues: { metal_type: "Gold", purity: "22K" },
    });
    expect(rwDraftRes.success).toBe(true);
    if (!rwDraftRes.success) return;
    const mediaProdId = rwDraftRes.data.id;

    // Cross-shop media attachment blocked
    const crossAttach = await attachProductImageAction(shopAId, mediaProdId, {
      storagePath: `/api/media/shops/${shopBId}/products/${mediaProdId}/hijacked.png`,
      sortOrder: 0,
      isPrimary: false,
    });
    expect(crossAttach.success).toBe(false);

    // Upload real PNG to private Supabase bucket
    const form = new FormData();
    form.set("file", new File([VALID_1X1_PNG_BYTES], "ring-front.png", { type: "image/png" }));
    form.set("altText", "Front angle");
    form.set("isPrimary", "true");

    const uploadRes = await uploadProductImageAction(shopAId, mediaProdId, form);
    expect(uploadRes.success).toBe(true);
    if (!uploadRes.success) return;

    const uploadedPath = uploadRes.data.storagePath;
    const objectKey = uploadedPath.replace(/^\/api\/media\//, "");
    uploadedStorageKeys.push(objectKey);

    // Attach second allowlisted image and test gallery reorder
    const attach2 = await attachProductImageAction(shopAId, mediaProdId, {
      storagePath: "https://images.unsplash.com/photo-1611652022419-a9419f74343d?w=700",
      altText: "Second angle",
      sortOrder: 1,
      isPrimary: false,
    });
    expect(attach2.success).toBe(true);
    if (attach2.success) {
      const reorderRes = await reorderProductImagesAction(shopAId, mediaProdId, [
        attach2.data.id,
        uploadRes.data.id,
      ]);
      expect(reorderRes.success).toBe(true);
      if (reorderRes.success) {
        const orderMap = new Map(reorderRes.data.map((i) => [i.id, i.sortOrder]));
        expect(orderMap.get(attach2.data.id)).toBe(0);
        expect(orderMap.get(uploadRes.data.id)).toBe(1);
      }
      await removeProductImageAction(shopAId, mediaProdId, attach2.data.id);
    }

    // /api/media/[...path] route authorization checks
    const pathSegments = objectKey.split("/");
    const makeReq = () => new NextRequest(`http://localhost/api/media/${objectKey}`);

    // Traversal attempt -> 400
    const badRes = await mediaRouteGET(makeReq(), {
      params: Promise.resolve({ path: ["shops", "..", "etc", "passwd.png"] }),
    });
    expect(badRes.status).toBe(400);

    // Draft product + unauthenticated -> 401
    mockSession(null);
    const unauthDraft = await mediaRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(unauthDraft.status).toBe(401);

    // Draft product + suspended account -> 403
    mockSession({
      ...sellerASession,
      profile: { ...sellerASession.profile!, accountStatus: "suspended" },
    });
    const suspendedDraft = await mediaRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(suspendedDraft.status).toBe(403);

    // Draft product + cross-tenant Shop B owner -> 403
    mockSession(sellerBSession);
    const foreignDraft = await mediaRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(foreignDraft.status).toBe(403);

    // Draft product + authorized Shop A staff member -> 200 image bytes
    mockSession(staffReadOnlySession);
    const staffDraft = await mediaRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(staffDraft.status).toBe(200);
    expect(staffDraft.headers.get("content-type")).toBe("image/png");
    expect(staffDraft.headers.get("cache-control")).toBe("private, no-store");

    // Publish product -> unauthenticated public visitor receives 200 OK
    mockSession(sellerASession);
    const pubRes = await transitionProductLifecycleAction(shopAId, mediaProdId, {
      nextStatus: "active",
    });
    expect(pubRes.success).toBe(true);

    mockSession(null);
    const publicActive = await mediaRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(publicActive.status).toBe(200);
    expect(publicActive.headers.get("cache-control")).toBe("public, max-age=300");
  });
});
