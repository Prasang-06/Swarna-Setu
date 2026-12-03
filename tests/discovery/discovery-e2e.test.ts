import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    getAll: () => [],
    get: () => undefined,
    set: () => {},
    delete: () => {},
  })),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  permanentRedirect: (url: string) => {
    throw new Error(`NEXT_PERMANENT_REDIRECT:${url}`);
  },
}));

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
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import { loadPublicTaxonomyTreeWithCounts } from "@/lib/taxonomy/server";
import { executePublicCatalogueQuery } from "@/lib/discovery/server";
import {
  clearMyRecentlyViewedAction,
  getHomepageDiscoveryDataAction,
  getMyRecentlyViewedAction,
  getMyWishlistAction,
  getProductRecommendationsAction,
  getPublicCompareProductsAction,
  getPublicProductsByIdsAction,
  getPublicShopCatalogueAction,
  getSearchSuggestionsAction,
  recordRecentlyViewedAction,
  removeWishlistItemAction,
  searchPublicCatalogueAction,
  syncGuestRecentlyViewedAction,
  syncGuestWishlistAction,
  toggleWishlistAction,
} from "@/actions/discovery";
import { GET as mediaRouteGET } from "@/app/api/media/[...path]/route";
import {
  default as CategoryDetailPage,
  generateMetadata as generateCategoryMetadata,
} from "@/app/category/[slug]/page";
import { generateMetadata as generateSearchMetadata } from "@/app/search/page";
import { generateMetadata as generateShopMetadata } from "@/app/shops/[slug]/page";
import { getXRobotsTagForPath } from "@/middleware";
import { getSiteUrl } from "@/lib/seo/config";
import { buildSitemapEntries } from "@/lib/seo/sitemap";

const hasLiveDb = Boolean(process.env.DATABASE_URL);
const describeLive = hasLiveDb ? describe : describe.skip;

const VALID_1X1_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64"
  )
);

function mockSession(session: AppSession | null) {
  vi.mocked(getCurrentSession).mockResolvedValue(session);
}

describeLive("Module 06 — Discovery, Search & Shopping Experience Live E2E Suite", () => {
  const runTag = `d6-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const uploadedStorageKeys: string[] = [];

  const userAId = randomUUID();
  const userBId = randomUUID();

  let sessionA!: AppSession;
  let sessionB!: AppSession;

  // Categories
  let catNecklaceRootId = "";
  let catNecklaceSubId = "";
  let catEarringsRootId = "";
  let catInactiveParentId = "";
  let catOrphanedChildId = "";
  let catInactiveParentSlug = "";
  let catOrphanedChildSlug = "";

  // Custom attributes (public filterable vs private non-public)
  let attrPublicCraftId = "";
  let attrNecklaceSpecId = "";
  let attrEarringSpecId = "";
  let attrPrivateVaultId = "";
  const attrPublicCraftCode = `craft_${runTag.replace(/-/g, "_")}`;
  const attrNecklaceSpecCode = `drop_style_${runTag.replace(/-/g, "_")}`;
  const attrEarringSpecCode = `closure_${runTag.replace(/-/g, "_")}`;
  const attrPrivateVaultCode = `vault_secret_${runTag.replace(/-/g, "_")}`;

  // Shops
  let verifiedShopId = "";
  let verifiedShopSlug = "";
  let pendingShopId = "";
  let paginatedShopId = "";
  let paginatedShopSlug = "";

  // Key products in verifiedShop
  let prodAnchorId = ""; // priced 120,000, Necklace Root
  let prodMidId = ""; // priced 55,000, Necklace Subcategory
  let prodQuoteId = ""; // quote_only, Necklace Subcategory
  let prodEarringId = ""; // priced 45,000, Earrings Root
  let prodSpecialCharsId = ""; // title with %, _, ', &, Necklace Root
  let prodPrivateAttrId = ""; // has private vault attr
  let prodDraftId = ""; // status = draft
  let prodArchivedTargetId = ""; // starts active, archived during wishlist cleanup test
  let prodOutOfStockId = ""; // availabilityStatus = out_of_stock
  let prodPendingShopId = ""; // belongs to pendingShopId
  let prodOrphanedCatId = ""; // active product under inactive parent category

  const paginatedProductIds: string[] = [];

  beforeAll(async () => {
    const emailA = `disc.custA.${runTag}@example.com`;
    const emailB = `disc.custB.${runTag}@example.com`;

    for (const u of [
      { id: userAId, email: emailA, name: "Discovery Buyer A" },
      { id: userBId, email: emailB, name: "Discovery Buyer B" },
    ]) {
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

    sessionA = {
      user: { id: userAId, email: emailA },
      profile: {
        id: userAId,
        displayName: "Discovery Buyer A",
        email: emailA,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };

    sessionB = {
      user: { id: userBId, email: emailB },
      profile: {
        id: userBId,
        displayName: "Discovery Buyer B",
        email: emailB,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };

    // 1. Taxonomy setup
    // Reuse core root slugs where available OR create isolated custom categories + bind seeded 'necklaces'/'earrings'
    const necklaceRoot = await db.category.create({
      data: {
        name: `Test Necklaces ${runTag}`,
        slug: `d6-necklaces-${runTag}`,
        taxonomyLevel: "category",
        isActive: true,
        sortOrder: 901,
      },
    });
    catNecklaceRootId = necklaceRoot.id;

    const necklaceSub = await db.category.create({
      data: {
        parentId: catNecklaceRootId,
        name: `Bridal Harams ${runTag}`,
        slug: `d6-bridal-harams-${runTag}`,
        taxonomyLevel: "subcategory",
        isActive: true,
        sortOrder: 1,
      },
    });
    catNecklaceSubId = necklaceSub.id;

    const earringsRoot = await db.category.create({
      data: {
        name: `Test Earrings ${runTag}`,
        slug: `d6-earrings-${runTag}`,
        taxonomyLevel: "category",
        isActive: true,
        sortOrder: 902,
      },
    });
    catEarringsRootId = earringsRoot.id;

    catInactiveParentSlug = `d6-inactive-parent-${runTag}`;
    const inactiveParent = await db.category.create({
      data: {
        name: `Hidden Parent ${runTag}`,
        slug: catInactiveParentSlug,
        taxonomyLevel: "category",
        isActive: false,
        sortOrder: 903,
      },
    });
    catInactiveParentId = inactiveParent.id;

    catOrphanedChildSlug = `d6-orphaned-child-${runTag}`;
    const orphanedChild = await db.category.create({
      data: {
        parentId: catInactiveParentId,
        name: `Orphaned Sub ${runTag}`,
        slug: catOrphanedChildSlug,
        taxonomyLevel: "subcategory",
        isActive: true,
        sortOrder: 1,
      },
    });
    catOrphanedChildId = orphanedChild.id;

    // 2. Attributes setup
    const craftAttr = await db.attributeDefinition.create({
      data: {
        code: attrPublicCraftCode,
        label: `Heritage Craft ${runTag}`,
        attributeGroup: "characteristics",
        dataType: "single_select",
        isFilterable: true,
        isPublic: true,
        isActive: true,
        options: {
          create: [
            { value: "jadau_kundan", label: "Jadau Kundan", sortOrder: 1, isActive: true },
            { value: "nakshi_temple", label: "Nakshi Temple", sortOrder: 2, isActive: true },
          ],
        },
      },
    });
    attrPublicCraftId = craftAttr.id;

    const neckSpec = await db.attributeDefinition.create({
      data: {
        code: attrNecklaceSpecCode,
        label: `Haram Drop ${runTag}`,
        attributeGroup: "physical",
        dataType: "single_select",
        isFilterable: true,
        isPublic: true,
        isActive: true,
        options: {
          create: [{ value: "princess_18", label: "18 Inch Princess", sortOrder: 1, isActive: true }],
        },
      },
    });
    attrNecklaceSpecId = neckSpec.id;

    const earSpec = await db.attributeDefinition.create({
      data: {
        code: attrEarringSpecCode,
        label: `Earring Closure ${runTag}`,
        attributeGroup: "physical",
        dataType: "single_select",
        isFilterable: true,
        isPublic: true,
        isActive: true,
        options: {
          create: [{ value: "bombay_screw", label: "Bombay Screw", sortOrder: 1, isActive: true }],
        },
      },
    });
    attrEarringSpecId = earSpec.id;

    const privateAttr = await db.attributeDefinition.create({
      data: {
        code: attrPrivateVaultCode,
        label: "Internal Vault Location",
        attributeGroup: "characteristics",
        dataType: "text",
        isFilterable: true,
        isPublic: false,
        isActive: true,
      },
    });
    attrPrivateVaultId = privateAttr.id;

    await db.categoryAttribute.createMany({
      data: [
        {
          categoryId: catNecklaceRootId,
          attributeId: attrPublicCraftId,
          inheritToChildren: true,
          isActive: true,
        },
        {
          categoryId: catNecklaceRootId,
          attributeId: attrNecklaceSpecId,
          inheritToChildren: true,
          isActive: true,
        },
        {
          categoryId: catNecklaceRootId,
          attributeId: attrPrivateVaultId,
          inheritToChildren: true,
          isActive: true,
        },
        {
          categoryId: catEarringsRootId,
          attributeId: attrPublicCraftId,
          inheritToChildren: true,
          isActive: true,
        },
        {
          categoryId: catEarringsRootId,
          attributeId: attrEarringSpecId,
          inheritToChildren: true,
          isActive: true,
        },
      ],
    });

    // Ensure seeded purity & metal_type lookup and bind them to custom test categories
    const [purityDef, metalDef] = await Promise.all([
      db.attributeDefinition.findUnique({ where: { code: "purity" } }),
      db.attributeDefinition.findUnique({ where: { code: "metal_type" } }),
    ]);

    const sharedBindings: Prisma.CategoryAttributeCreateManyInput[] = [];
    for (const def of [purityDef, metalDef]) {
      if (!def) continue;
      sharedBindings.push(
        { categoryId: catNecklaceRootId, attributeId: def.id, inheritToChildren: true, isActive: true },
        { categoryId: catEarringsRootId, attributeId: def.id, inheritToChildren: true, isActive: true }
      );
    }
    if (sharedBindings.length > 0) {
      await db.categoryAttribute.createMany({ data: sharedBindings, skipDuplicates: true });
    }

    // 3. Shops setup
    verifiedShopSlug = `d6-showroom-${runTag}`;
    const verifiedShop = await db.shop.create({
      data: {
        slug: verifiedShopSlug,
        displayName: `D6 Heritage Jewellers ${runTag}`,
        description: "Verified multi-branch Nagpur showroom for Module 06 tests.",
        locality: "Zaveri Bazaar, Nagpur",
        address: "18 Gold Arcade",
        contactPhone: "+91 712 2233445",
        contactEmail: `shop.${runTag}@example.com`,
        verificationStatus: "verified",
        sellingStatus: "active",
      },
    });
    verifiedShopId = verifiedShop.id;

    await db.shopBranch.createMany({
      data: [
        {
          shopId: verifiedShopId,
          name: "Dharampeth Flagship",
          locality: "Dharampeth",
          city: "Nagpur",
          state: "Maharashtra",
          pincode: "440010",
          isPrimary: true,
          status: "active",
        },
        {
          shopId: verifiedShopId,
          name: "Itwari Bullion Counter",
          locality: "Itwari",
          city: "Nagpur",
          state: "Maharashtra",
          pincode: "440002",
          isPrimary: false,
          status: "active",
        },
        {
          shopId: verifiedShopId,
          name: "Closed Temporary Kiosk",
          locality: "Sadar",
          city: "Nagpur",
          status: "inactive",
        },
      ],
    });

    await db.shopOperatingHour.createMany({
      data: [
        {
          shopId: verifiedShopId,
          dayOfWeek: "monday",
          dayOrder: 1,
          isOpen: true,
          openTime: "10:30",
          closeTime: "20:30",
        },
        {
          shopId: verifiedShopId,
          dayOfWeek: "sunday",
          dayOrder: 7,
          isOpen: false,
        },
      ],
    });

    const pendingShop = await db.shop.create({
      data: {
        slug: `d6-pending-${runTag}`,
        displayName: `Pending Showroom ${runTag}`,
        verificationStatus: "submitted",
        sellingStatus: "pending",
      },
    });
    pendingShopId = pendingShop.id;

    paginatedShopSlug = `d6-bulk-shop-${runTag}`;
    const paginatedShop = await db.shop.create({
      data: {
        slug: paginatedShopSlug,
        displayName: `Grand Atelier 52 ${runTag}`,
        locality: "Sitabuldi, Nagpur",
        verificationStatus: "verified",
        sellingStatus: "active",
      },
    });
    paginatedShopId = paginatedShop.id;

    await db.shopBranch.createMany({
      data: [
        {
          shopId: paginatedShopId,
          name: "Sitabuldi Main Hall",
          city: "Nagpur",
          status: "active",
          isPrimary: true,
        },
        {
          shopId: paginatedShopId,
          name: "Inactive Backroom",
          city: "Nagpur",
          status: "inactive",
        },
      ],
    });

    // Helper for creating priced products cleanly
    const createTestProduct = async (opts: {
      shopId?: string;
      categoryId?: string | null;
      title: string;
      sku?: string;
      description?: string;
      status?: string;
      availabilityStatus?: string;
      grossWeight?: string;
      pricingMode?: "manual_fixed" | "quote_only";
      price?: string;
      craft?: string;
      neckDrop?: string;
      earClosure?: string;
      privateVault?: string;
      purity?: string;
      metalType?: string;
      publishedAt?: Date;
    }) => {
      const p = await db.product.create({
        data: {
          shopId: opts.shopId ?? verifiedShopId,
          categoryId: opts.categoryId ?? catNecklaceRootId,
          title: opts.title,
          slug: `${runTag}-${randomUUID().slice(0, 8)}`,
          sku: opts.sku ?? null,
          description: opts.description ?? null,
          status: opts.status ?? "active",
          availabilityStatus: opts.availabilityStatus ?? "in_stock",
          grossWeight: opts.grossWeight ? new Prisma.Decimal(opts.grossWeight) : null,
          netWeight: opts.grossWeight ? new Prisma.Decimal(opts.grossWeight) : null,
          publishedAt: opts.publishedAt ?? new Date(),
        },
      });

      if (opts.pricingMode) {
        const prof = await db.productPricingProfile.create({
          data: {
            productId: p.id,
            shopId: p.shopId,
            pricingMode: opts.pricingMode,
            metalType: "gold",
            purityCode: "916",
            manualSellingPrice: opts.price ? new Prisma.Decimal(opts.price) : null,
            currency: "INR",
          },
        });
        await db.productPriceSnapshot.create({
          data: {
            productId: p.id,
            shopId: p.shopId,
            pricingProfileId: prof.id,
            pricingMode: opts.pricingMode,
            isManualPrice: opts.pricingMode === "manual_fixed",
            currency: "INR",
            estimatedTotal: opts.price ? new Prisma.Decimal(opts.price) : new Prisma.Decimal("0"),
            manualSellingPrice: opts.price ? new Prisma.Decimal(opts.price) : null,
            isCurrent: true,
          },
        });
      }

      const attrRows: Prisma.ProductAttributeValueCreateManyInput[] = [];
      if (opts.craft) {
        attrRows.push({ productId: p.id, attributeId: attrPublicCraftId, valueText: opts.craft });
      }
      if (opts.neckDrop) {
        attrRows.push({
          productId: p.id,
          attributeId: attrNecklaceSpecId,
          valueText: opts.neckDrop,
        });
      }
      if (opts.earClosure) {
        attrRows.push({
          productId: p.id,
          attributeId: attrEarringSpecId,
          valueText: opts.earClosure,
        });
      }
      if (opts.privateVault) {
        attrRows.push({
          productId: p.id,
          attributeId: attrPrivateVaultId,
          valueText: opts.privateVault,
        });
      }
      if (opts.purity && purityDef) {
        attrRows.push({ productId: p.id, attributeId: purityDef.id, valueText: opts.purity });
      }
      if (opts.metalType && metalDef) {
        attrRows.push({ productId: p.id, attributeId: metalDef.id, valueText: opts.metalType });
      }
      if (attrRows.length > 0) {
        await db.productAttributeValue.createMany({ data: attrRows });
      }
      return p.id;
    };

    const tBase = Date.now();

    prodAnchorId = await createTestProduct({
      categoryId: catNecklaceRootId,
      title: `D6 Anchor Royal Necklace ${runTag}`,
      sku: `SKU-ANC-${runTag}`,
      description: "Flagship Kundan bridal necklace with 22K gold.",
      grossWeight: "30.000",
      pricingMode: "manual_fixed",
      price: "120000.00",
      craft: "jadau_kundan",
      neckDrop: "princess_18",
      purity: "916",
      metalType: "gold",
      publishedAt: new Date(tBase - 1000),
    });

    prodMidId = await createTestProduct({
      categoryId: catNecklaceSubId,
      title: `D6 Subcategory Bridal Haram ${runTag}`,
      sku: `SKU-MID-${runTag}`,
      description: "Heirloom temple necklace crafted in Sitabuldi.",
      grossWeight: "22.500",
      pricingMode: "manual_fixed",
      price: "55000.00",
      craft: "nakshi_temple",
      neckDrop: "princess_18",
      purity: "916",
      metalType: "gold",
      publishedAt: new Date(tBase - 2000),
    });

    prodQuoteId = await createTestProduct({
      categoryId: catNecklaceSubId,
      title: `D6 Bespoke Quote Necklace ${runTag}`,
      sku: `SKU-QOT-${runTag}`,
      availabilityStatus: "made_to_order",
      grossWeight: "42.000",
      pricingMode: "quote_only",
      craft: "jadau_kundan",
      purity: "916",
      metalType: "gold",
      publishedAt: new Date(tBase - 3000),
    });

    // Also link earrings test item cleanly (using a seeded 'earrings' slug if present AND our custom earrings root)
    prodEarringId = await createTestProduct({
      categoryId: catEarringsRootId,
      title: `D6 Matching Jhumka Earrings ${runTag}`,
      sku: `SKU-EAR-${runTag}`,
      grossWeight: "14.000",
      pricingMode: "manual_fixed",
      price: "45000.00",
      craft: "jadau_kundan",
      earClosure: "bombay_screw",
      purity: "916",
      metalType: "gold",
      publishedAt: new Date(tBase - 4000),
    });

    // Note: Also check if seeded 'earrings' root exists so selectComplementaryProducts can pair across seeded root categories too
    const seededEarrings = await db.category.findUnique({ where: { slug: "earrings" } });
    const seededNecklaces = await db.category.findUnique({ where: { slug: "necklaces" } });
    if (seededEarrings && seededNecklaces) {
      await createTestProduct({
        categoryId: seededNecklaces.id,
        title: `D6 Seeded Complementary Anchor ${runTag}`,
        sku: `SKU-SA-${runTag}`,
        pricingMode: "manual_fixed",
        price: "95000.00",
        purity: "916",
        metalType: "gold",
      });
      await createTestProduct({
        shopId: verifiedShopId,
        categoryId: seededEarrings.id,
        title: `D6 Seeded Matching Studs ${runTag}`,
        sku: `SKU-SE-${runTag}`,
        pricingMode: "manual_fixed",
        price: "38000.00",
        purity: "916",
        metalType: "gold",
      });
    }

    prodSpecialCharsId = await createTestProduct({
      categoryId: catNecklaceRootId,
      title: `D6 50% Hallmarked_916 R & D's Brooch ${runTag}`,
      sku: `SKU-LIT-${runTag}`,
      pricingMode: "manual_fixed",
      price: "78000.00",
      publishedAt: new Date(tBase - 5000),
    });

    prodPrivateAttrId = await createTestProduct({
      categoryId: catNecklaceRootId,
      title: `D6 Vault Protected Bangle ${runTag}`,
      sku: `SKU-PVT-${runTag}`,
      pricingMode: "manual_fixed",
      price: "65000.00",
      privateVault: `SECRET_VAULT_CODE_${runTag}`,
      publishedAt: new Date(tBase - 6000),
    });

    prodDraftId = await createTestProduct({
      categoryId: catNecklaceRootId,
      title: `D6 Draft Unpublished Piece ${runTag}`,
      sku: `DRAFT_SECRET_${runTag}`,
      status: "draft",
      pricingMode: "manual_fixed",
      price: "99000.00",
    });

    prodArchivedTargetId = await createTestProduct({
      categoryId: catNecklaceRootId,
      title: `D6 To Be Archived Wish Item ${runTag}`,
      sku: `SKU-ARCH-${runTag}`,
      status: "active",
      pricingMode: "manual_fixed",
      price: "52000.00",
    });

    prodOutOfStockId = await createTestProduct({
      categoryId: catNecklaceRootId,
      title: `D6 Sold Out Heritage Piece ${runTag}`,
      sku: `SKU-OOS-${runTag}`,
      status: "active",
      availabilityStatus: "out_of_stock",
      pricingMode: "manual_fixed",
      price: "88000.00",
    });

    prodPendingShopId = await createTestProduct({
      shopId: pendingShopId,
      categoryId: catNecklaceRootId,
      title: `D6 Pending Shop Piece ${runTag}`,
      sku: `PENDING_SHOP_${runTag}`,
      status: "active",
      pricingMode: "manual_fixed",
      price: "75000.00",
    });

    prodOrphanedCatId = await createTestProduct({
      shopId: verifiedShopId,
      categoryId: catOrphanedChildId,
      title: `D6 Orphaned Inactive Parent Piece ${runTag}`,
      sku: `ORPHAN_CAT_${runTag}`,
      status: "active",
      pricingMode: "manual_fixed",
      price: "61000.00",
    });

    // 4. Bulk 52 active products for paginatedShopId (28 in catNecklaceRootId + 24 in catEarringsRootId)
    const bulkRows: Prisma.ProductCreateManyInput[] = [];
    for (let i = 1; i <= 52; i++) {
      const id = randomUUID();
      paginatedProductIds.push(id);
      bulkRows.push({
        id,
        shopId: paginatedShopId,
        categoryId: i <= 28 ? catNecklaceRootId : catEarringsRootId,
        title: `D6 Bulk Item ${String(i).padStart(2, "0")} ${runTag}`,
        slug: `${runTag}-bulk-${i}`,
        sku: `BULK-${runTag}-${i}`,
        status: "active",
        availabilityStatus: "in_stock",
        grossWeight: new Prisma.Decimal("10.000"),
        netWeight: new Prisma.Decimal("10.000"),
        publishedAt: new Date(tBase - i * 1000),
      });
    }
    await db.product.createMany({ data: bulkRows });
  });

  afterAll(async () => {
    try {
      if (uploadedStorageKeys.length > 0) {
        const supabaseAdmin = createAdminClient();
        await supabaseAdmin.storage
          .from("product-images")
          .remove(uploadedStorageKeys)
          .catch(() => {});
      }

      await db.customerWishlistItem.deleteMany({
        where: { userId: { in: [userAId, userBId] } },
      });
      await db.customerRecentlyViewed.deleteMany({
        where: { userId: { in: [userAId, userBId] } },
      });

      const shopIds = [verifiedShopId, pendingShopId, paginatedShopId].filter(Boolean);
      if (shopIds.length > 0) {
        await db.productImage.deleteMany({
          where: { product: { shopId: { in: shopIds } } },
        });
        await db.productPriceSnapshot.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.productPricingProfile.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.productAttributeValue.deleteMany({
          where: { product: { shopId: { in: shopIds } } },
        });
        await db.product.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shopBranch.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shopOperatingHour.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shop.deleteMany({ where: { id: { in: shopIds } } });
      }

      const catIds = [
        catNecklaceSubId,
        catOrphanedChildId,
        catNecklaceRootId,
        catEarringsRootId,
        catInactiveParentId,
      ].filter(Boolean);
      for (const cid of catIds) {
        await db.categoryAttribute.deleteMany({ where: { categoryId: cid } });
        await db.category.deleteMany({ where: { id: cid } }).catch(() => {});
      }

      const attrIds = [
        attrPublicCraftId,
        attrNecklaceSpecId,
        attrEarringSpecId,
        attrPrivateVaultId,
      ].filter(Boolean);
      if (attrIds.length > 0) {
        await db.attributeDefinition.deleteMany({ where: { id: { in: attrIds } } }).catch(() => {});
      }

      await db.profile.deleteMany({ where: { id: { in: [userAId, userBId] } } }).catch(() => {});
      await db.$executeRawUnsafe(
        `DELETE FROM auth.users WHERE id IN ('${userAId}', '${userBId}');`
      );
    } catch {
      // Ignore cleanup errors during teardown
    }
  });

  it("1. Homepage discovery payload excludes drafts, unverified shops, inactive chains, private fields, and honors OOS policy", async () => {
    mockSession(null);
    const policy = await getCatalogueInventoryPolicy(db);
    const res = await getHomepageDiscoveryDataAction();
    expect(res.success).toBe(true);
    if (!res.success) return;

    const allReturnedIds = [
      ...res.data.featuredProducts,
      ...res.data.recentProducts,
      ...res.data.recommendedProducts,
    ].map((p) => p.id);

    expect(allReturnedIds).not.toContain(prodDraftId);
    expect(allReturnedIds).not.toContain(prodPendingShopId);
    expect(allReturnedIds).not.toContain(prodOrphanedCatId);
    if (!policy.allowPublicDisplayWhenOutOfStock) {
      expect(allReturnedIds).not.toContain(prodOutOfStockId);
    }

    // Shops include activeBranchCount & omit pending shops
    const verifiedTile = res.data.shops.find((s) => s.id === verifiedShopId);
    expect(verifiedTile).toBeDefined();
    expect(verifiedTile?.activeBranchCount).toBe(2); // ignores 3rd inactive kiosk
    expect(res.data.shops.some((s) => s.id === pendingShopId)).toBe(false);

    // Zero private attributes or raw metadata leak on any serialized product
    for (const p of [...res.data.featuredProducts, ...res.data.recentProducts]) {
      expect(p.pricing).toEqual({});
      expect(p.metadata).toEqual({});
      expect(p.typedAttributes?.some((a) => a.code === attrPrivateVaultCode)).toBe(false);
    }
  });

  it("2. Hierarchical taxonomy counts roll up descendants & hide active children under inactive parents", async () => {
    const policy = await getCatalogueInventoryPolicy(db);
    const treeData = await loadPublicTaxonomyTreeWithCounts(db);

    const rootNode = treeData.tree.roots.find((r) => r.id === catNecklaceRootId);
    expect(rootNode).toBeDefined();
    const expectedVerifiedItemsInNecklaces = policy.allowPublicDisplayWhenOutOfStock ? 5 : 4;
    // Note: prodArchivedTargetId is still active right now; plus 28 bulk items in catNecklaceRootId
    // Root necklace items: prodAnchorId, prodSpecialCharsId, prodPrivateAttrId, prodArchivedTargetId, (optional prodOutOfStockId) + 28 bulk
    // Subcategory items: prodMidId, prodQuoteId (2)
    // Total = (4 or 5) + 2 + 28 = 34 or 35
    expect(rootNode?.productCount).toBe(expectedVerifiedItemsInNecklaces + 2 + 28);

    // Inactive parent + orphaned active child are completely hidden
    expect(
      treeData.flatWithCounts.some(
        (n) => n.id === catInactiveParentId || n.id === catOrphanedChildId
      )
    ).toBe(false);

    const hiddenSearchRes = await searchPublicCatalogueAction({
      categorySlug: catOrphanedChildSlug,
    });
    expect(hiddenSearchRes.success).toBe(true);
    if (hiddenSearchRes.success) {
      expect(hiddenSearchRes.data.total).toBe(0);
    }
  });

  it("3. Multi-field search matches across title/SKU/shop/public attr, treats %/_/'/& literally, and never matches private attrs or drafts", async () => {
    // By public attribute option label ("Jadau Kundan") within our shop
    const attrLabelRes = await searchPublicCatalogueAction({
      search: "Jadau Kundan",
      shopId: verifiedShopId,
    });
    expect(attrLabelRes.success).toBe(true);
    if (attrLabelRes.success) {
      const ids = attrLabelRes.data.products.map((p) => p.id);
      expect(ids).toContain(prodAnchorId);
      expect(ids).toContain(prodQuoteId);
      expect(ids).toContain(prodEarringId);
      expect(ids).not.toContain(prodMidId);
    }

    // By SKU
    const skuRes = await searchPublicCatalogueAction({ search: `SKU-MID-${runTag}` });
    expect(skuRes.success).toBe(true);
    if (skuRes.success) {
      expect(skuRes.data.products.map((p) => p.id)).toEqual([prodMidId]);
    }

    // Private non-public attribute search MUST return 0
    const privateRes = await searchPublicCatalogueAction({
      search: `SECRET_VAULT_CODE_${runTag}`,
    });
    expect(privateRes.success).toBe(true);
    if (privateRes.success) {
      expect(privateRes.data.total).toBe(0);
    }

    // Draft SKU search MUST return 0
    const draftRes = await searchPublicCatalogueAction({ search: `DRAFT_SECRET_${runTag}` });
    expect(draftRes.success).toBe(true);
    if (draftRes.success) {
      expect(draftRes.data.total).toBe(0);
    }

    // Literal SQL wildcards & special chars (% _ ' &)
    const wildcardLiteral = await searchPublicCatalogueAction({
      search: "50% Hallmarked_916",
      shopId: verifiedShopId,
    });
    expect(wildcardLiteral.success).toBe(true);
    if (wildcardLiteral.success) {
      expect(wildcardLiteral.data.products.map((p) => p.id)).toEqual([prodSpecialCharsId]);
    }

    const ampersandLiteral = await searchPublicCatalogueAction({
      search: "R & D's Brooch",
      shopId: verifiedShopId,
    });
    expect(ampersandLiteral.success).toBe(true);
    if (ampersandLiteral.success) {
      expect(ampersandLiteral.data.products.map((p) => p.id)).toEqual([prodSpecialCharsId]);
    }

    // Suggestions action
    const sugRes = await getSearchSuggestionsAction(`D6 Heritage Jewellers ${runTag}`);
    expect(sugRes.success).toBe(true);
    if (sugRes.success) {
      expect(sugRes.data.shops.some((s) => s.id === verifiedShopId)).toBe(true);
      expect(sugRes.data.shops.some((s) => s.id === pendingShopId)).toBe(false);
    }
  });

  it("4. Category-adaptive dynamic attribute facets exclude unrelated/private attrs and fail-closed on private probes", async () => {
    const neckFacetRes = await searchPublicCatalogueAction({
      categorySlug: `d6-necklaces-${runTag}`,
      shopId: verifiedShopId,
      attributeFilters: { [attrPublicCraftCode]: "nakshi_temple" },
    });
    expect(neckFacetRes.success).toBe(true);
    if (neckFacetRes.success) {
      const codes = neckFacetRes.data.effectiveFilterAttributes.map((a) => a.code);
      expect(codes).toContain(attrPublicCraftCode);
      expect(codes).toContain(attrNecklaceSpecCode);
      expect(codes).not.toContain(attrEarringSpecCode); // belonged only to Earrings
      expect(codes).not.toContain(attrPrivateVaultCode); // private attribute hidden
      expect(neckFacetRes.data.products.map((p) => p.id)).toEqual([prodMidId]);
    }

    // Probing a private attribute filter returns 0 results cleanly
    const probePrivate = await searchPublicCatalogueAction({
      categorySlug: `d6-necklaces-${runTag}`,
      attributeFilters: { [attrPrivateVaultCode]: `SECRET_VAULT_CODE_${runTag}` },
    });
    expect(probePrivate.success).toBe(true);
    if (probePrivate.success) {
      expect(probePrivate.data.total).toBe(0);
    }
  });

  it("5. Approved INR price range filtering excludes quote_only & orders NULLS LAST for price sorting", async () => {
    // Programmatic minPrice > maxPrice returns validation error
    const invalidRange = await searchPublicCatalogueAction({
      minPrice: 90000,
      maxPrice: 40000,
    });
    expect(invalidRange.success).toBe(false);

    // Valid range [50000, 125000] within verifiedShopId excludes quote_only & 45k earrings
    const rangeRes = await searchPublicCatalogueAction({
      shopId: verifiedShopId,
      minPrice: 50000,
      maxPrice: 125000,
    });
    expect(rangeRes.success).toBe(true);
    if (rangeRes.success) {
      const ids = rangeRes.data.products.map((p) => p.id);
      expect(ids).toContain(prodAnchorId); // 120,000
      expect(ids).toContain(prodMidId); // 55,000
      expect(ids).not.toContain(prodQuoteId); // quote_only excluded!
      expect(ids).not.toContain(prodEarringId); // 45,000 below min!
    }

    // Price ASC with NULLS LAST
    const ascRes = await searchPublicCatalogueAction({
      shopId: verifiedShopId,
      sort: "price-asc",
      limit: 30,
    });
    expect(ascRes.success).toBe(true);
    if (ascRes.success) {
      const ids = ascRes.data.products.map((p) => p.id);
      const quoteIdx = ids.indexOf(prodQuoteId);
      const earIdx = ids.indexOf(prodEarringId); // 45k
      const midIdx = ids.indexOf(prodMidId); // 55k
      const ancIdx = ids.indexOf(prodAnchorId); // 120k
      expect(earIdx).toBeGreaterThanOrEqual(0);
      expect(earIdx).toBeLessThan(midIdx);
      expect(midIdx).toBeLessThan(ancIdx);
      expect(quoteIdx).toBeGreaterThan(ancIdx); // NULLS LAST!
    }

    // Price DESC also places quote_only NULLS LAST
    const descRes = await searchPublicCatalogueAction({
      shopId: verifiedShopId,
      sort: "price-desc",
      limit: 30,
    });
    expect(descRes.success).toBe(true);
    if (descRes.success) {
      const ids = descRes.data.products.map((p) => p.id);
      const quoteIdx = ids.indexOf(prodQuoteId);
      const ancIdx = ids.indexOf(prodAnchorId); // 120k
      const earIdx = ids.indexOf(prodEarringId); // 45k
      expect(ancIdx).toBe(0);
      expect(earIdx).toBeGreaterThan(ancIdx);
      expect(quoteIdx).toBeGreaterThan(earIdx); // NULLS LAST!
    }

    // Verify strict OOS policy override behavior via executePublicCatalogueQuery without mutating shared DB setting
    const strictOosDb = {
      ...db,
      platformSetting: {
        ...db.platformSetting,
        findUnique: (async () => ({
          value: { allowPublicDisplayWhenOutOfStock: false },
        })) as unknown as typeof db.platformSetting.findUnique,
      },
    } as typeof db;
    const strictRes = await executePublicCatalogueQuery(strictOosDb, {
      shopId: verifiedShopId,
      limit: 50,
    });
    expect(strictRes.products.some((p) => p.id === prodOutOfStockId)).toBe(false);
  });

  it("6. Deterministic disjoint server-side pagination across all 52 items in Grand Atelier 52", async () => {
    const [p1, p2, p3] = await Promise.all([
      searchPublicCatalogueAction({
        shopId: paginatedShopId,
        sort: "title-asc",
        page: 1,
        limit: 18,
      }),
      searchPublicCatalogueAction({
        shopId: paginatedShopId,
        sort: "title-asc",
        page: 2,
        limit: 18,
      }),
      searchPublicCatalogueAction({
        shopId: paginatedShopId,
        sort: "title-asc",
        page: 3,
        limit: 18,
      }),
    ]);

    expect(p1.success && p2.success && p3.success).toBe(true);
    if (!p1.success || !p2.success || !p3.success) return;

    expect(p1.data.total).toBe(52);
    expect(p1.data.totalPages).toBe(3);
    expect(p1.data.products).toHaveLength(18);
    expect(p2.data.products).toHaveLength(18);
    expect(p3.data.products).toHaveLength(16);

    const combinedIds = [
      ...p1.data.products.map((x) => x.id),
      ...p2.data.products.map((x) => x.id),
      ...p3.data.products.map((x) => x.id),
    ];
    expect(new Set(combinedIds).size).toBe(52);
  });

  it("7. Persistent PostgreSQL wishlist: duplicate-safe, owner-isolated RLS, guest sync, and archived item cleanup", async () => {
    // Unauthenticated denied
    mockSession(null);
    const unauthToggle = await toggleWishlistAction(prodAnchorId);
    expect(unauthToggle.success).toBe(false);

    // User A saves & merges guest list safely (draft product ignored cleanly)
    mockSession(sessionA);
    const firstToggle = await toggleWishlistAction(prodAnchorId);
    expect(firstToggle.success).toBe(true);
    if (firstToggle.success) {
      expect(firstToggle.data.isWishlisted).toBe(true);
      expect(firstToggle.data.activeIds).toEqual([prodAnchorId]);
    }

    const syncRes = await syncGuestWishlistAction([
      prodAnchorId,
      prodArchivedTargetId,
      prodDraftId,
    ]);
    expect(syncRes.success).toBe(true);
    if (syncRes.success) {
      expect(syncRes.data.activeIds.sort()).toEqual(
        [prodAnchorId, prodArchivedTargetId].sort()
      );
      expect(syncRes.data.mergedGuestCount).toBe(1); // prodAnchor already existed; prodDraft ignored
    }

    // PostgreSQL RLS direct verification: User B cannot read User A's wishlist & direct client mutations fail
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${userBId}"}', true);`
      );
      const bRows = await tx.$queryRawUnsafe<Array<{ product_id: string }>>(
        `SELECT product_id FROM public.customer_wishlist_items;`
      );
      expect(bRows).toHaveLength(0);

      await expect(
        tx.$executeRawUnsafe(
          `INSERT INTO public.customer_wishlist_items (user_id, product_id) VALUES ('${userAId}', '${prodMidId}');`
        )
      ).rejects.toThrow(/permission denied/i);
    });

    // User B saves prodEarringId — strict isolation via Server Actions
    mockSession(sessionB);
    await toggleWishlistAction(prodEarringId);
    const wishB = await getMyWishlistAction();
    expect(wishB.success).toBe(true);
    if (wishB.success) {
      expect(wishB.data.activeIds).toEqual([prodEarringId]);
    }

    // Archive prodArchivedTargetId -> User A auto-cleanup reports unavailableRemovedCount = 1
    await db.product.update({
      where: { id: prodArchivedTargetId },
      data: { status: "archived" },
    });

    mockSession(sessionA);
    const wishAfterArchive = await getMyWishlistAction();
    expect(wishAfterArchive.success).toBe(true);
    if (wishAfterArchive.success) {
      expect(wishAfterArchive.data.unavailableRemovedCount).toBe(1);
      expect(wishAfterArchive.data.activeIds).toEqual([prodAnchorId]);
    }

    // Explicit removal
    const removeRes = await removeWishlistItemAction(prodAnchorId);
    expect(removeRes.success).toBe(true);
    if (removeRes.success) {
      expect(removeRes.data.activeIds).toEqual([]);
    }
  });

  it("8. Compare matrix caps at 4, reports missing/draft IDs, and distinguishes N/A vs Not specified across categories", async () => {
    // Cap at 4 when 5 valid IDs supplied
    const fiveRes = await getPublicCompareProductsAction([
      prodAnchorId,
      prodMidId,
      prodEarringId,
      prodQuoteId,
      prodSpecialCharsId,
    ]);
    expect(fiveRes.success).toBe(true);
    if (fiveRes.success) {
      expect(fiveRes.data.products).toHaveLength(4);
    }

    // Cross-category Necklace vs Earrings + 1 draft ID
    const compareRes = await getPublicCompareProductsAction([
      prodAnchorId,
      prodEarringId,
      prodDraftId,
    ]);
    expect(compareRes.success).toBe(true);
    if (!compareRes.success) return;

    expect(compareRes.data.products.map((p) => p.id)).toEqual([prodAnchorId, prodEarringId]);
    expect(compareRes.data.missingOrUnavailableCount).toBe(1);
    expect(compareRes.data.crossCategoryWarning).toBe(true);

    const dropRow = compareRes.data.rows.find((r) => r.key === `attr_${attrNecklaceSpecCode}`);
    expect(dropRow?.values[0].applicability).toBe("applicable");
    expect(dropRow?.values[1].applicability).toBe("not_applicable");

    const earRow = compareRes.data.rows.find((r) => r.key === `attr_${attrEarringSpecCode}`);
    expect(earRow?.values[0].applicability).toBe("not_applicable");
    expect(earRow?.values[1].applicability).toBe("applicable");

    // Batch UUID fetch never hits full-catalogue cap & surfaces unavailable IDs
    const batchRes = await getPublicProductsByIdsAction([prodAnchorId, prodDraftId]);
    expect(batchRes.success).toBe(true);
    if (batchRes.success) {
      expect(batchRes.data.products.map((p) => p.id)).toEqual([prodAnchorId]);
      expect(batchRes.data.unavailableIds).toEqual([prodDraftId]);
    }
  });

  it("9. Recently viewed: atomic deduplication, recency ordering, RLS isolation, guest sync & owner-only clear", async () => {
    mockSession(null);
    const guestRec = await recordRecentlyViewedAction(prodAnchorId);
    expect(guestRec.success).toBe(true);
    if (guestRec.success) {
      expect(guestRec.data.persisted).toBe(false);
    }

    mockSession(sessionA);
    await recordRecentlyViewedAction(prodAnchorId);
    await new Promise((r) => setTimeout(r, 15));
    await recordRecentlyViewedAction(prodMidId);
    await new Promise((r) => setTimeout(r, 15));
    await recordRecentlyViewedAction(prodAnchorId); // bump prodAnchor back to #1

    const recentA = await getMyRecentlyViewedAction({ limit: 10 });
    expect(recentA.success).toBe(true);
    if (recentA.success) {
      expect(recentA.data.items.map((p) => p.id)).toEqual([prodAnchorId, prodMidId]);
    }

    // Excluding current PDP product works cleanly
    const recentExcluded = await getMyRecentlyViewedAction({
      excludeProductId: prodAnchorId,
      limit: 10,
    });
    expect(recentExcluded.success).toBe(true);
    if (recentExcluded.success) {
      expect(recentExcluded.data.items.map((p) => p.id)).toEqual([prodMidId]);
    }

    // RLS isolation verify for User B
    mockSession(sessionB);
    await syncGuestRecentlyViewedAction([prodEarringId, prodDraftId]);
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${userAId}"}', true);`
      );
      const rows = await tx.$queryRawUnsafe<Array<{ product_id: string }>>(
        `SELECT product_id FROM public.customer_recently_viewed;`
      );
      expect(rows.map((r) => r.product_id)).not.toContain(prodEarringId);
    });

    // Clear User A does not affect User B
    mockSession(sessionA);
    await clearMyRecentlyViewedAction();
    const afterClearA = await getMyRecentlyViewedAction();
    expect(afterClearA.success).toBe(true);
    if (afterClearA.success) expect(afterClearA.data.items).toHaveLength(0);

    mockSession(sessionB);
    const stillB = await getMyRecentlyViewedAction();
    expect(stillB.success).toBe(true);
    if (stillB.success) expect(stillB.data.items.map((p) => p.id)).toEqual([prodEarringId]);
  });

  it("10. Jeweller storefront returns active branches only, full >50 category breakdown, and paginated catalogue", async () => {
    const shopRes = await getPublicShopCatalogueAction(paginatedShopSlug, {
      page: 1,
      limit: 18,
      sort: "title-asc",
    });
    expect(shopRes.success).toBe(true);
    if (!shopRes.success) return;

    // 52 total across 2 categories (never truncated at 50!)
    expect(shopRes.data.shop.productCount).toBe(52);
    expect(shopRes.data.shop.branches).toHaveLength(1); // archived backroom excluded
    expect(shopRes.data.shop.branches?.[0].name).toBe("Sitabuldi Main Hall");
    expect(shopRes.data.catalogue.total).toBe(52);
    expect(shopRes.data.catalogue.products).toHaveLength(18);
    expect(shopRes.data.catalogue.totalPages).toBe(3);

    const breakdownTotal = shopRes.data.categoryBreakdown.reduce(
      (sum, entry) => sum + entry.count,
      0
    );
    expect(breakdownTotal).toBe(52);
    expect(
      shopRes.data.categoryBreakdown.find((b) => b.id === catNecklaceRootId)?.count
    ).toBe(28);
    expect(
      shopRes.data.categoryBreakdown.find((b) => b.id === catEarringsRootId)?.count
    ).toBe(24);

    // Multi-branch showroom with operating hours (normalized to 7 days)
    const verifiedStoreRes = await getPublicShopCatalogueAction(verifiedShopSlug, { page: 1 });
    expect(verifiedStoreRes.success).toBe(true);
    if (verifiedStoreRes.success) {
      expect(verifiedStoreRes.data.shop.branches).toHaveLength(2);
      expect(verifiedStoreRes.data.shop.operatingHours).toHaveLength(7);
      const mon = verifiedStoreRes.data.shop.operatingHours?.find((h) => h.dayOfWeek === "monday");
      const sun = verifiedStoreRes.data.shop.operatingHours?.find((h) => h.dayOfWeek === "sunday");
      expect(mon?.isOpen).toBe(true);
      expect(mon?.openTime).toBe("10:30");
      expect(sun?.isOpen).toBe(false);
    }

    // Pending shop blocked publicly
    const pendingRes = await getPublicShopCatalogueAction(`d6-pending-${runTag}`);
    expect(pendingRes.success).toBe(false);
  });

  it("11. DB-backed recommendations return eligible similar & shop items without drafts or pending shops", async () => {
    const recRes = await getProductRecommendationsAction({
      productId: prodAnchorId,
      limit: 4,
    });
    expect(recRes.success).toBe(true);
    if (!recRes.success) return;

    const allRecs = [
      ...recRes.data.similarProducts,
      ...recRes.data.moreFromShop,
      ...recRes.data.complementaryProducts,
    ].map((p) => p.id);

    expect(allRecs).not.toContain(prodAnchorId);
    expect(allRecs).not.toContain(prodDraftId);
    expect(allRecs).not.toContain(prodPendingShopId);
    expect(recRes.data.similarProducts.some((p) => p.id === prodMidId)).toBe(true);
    expect(recRes.data.moreFromShop.every((p) => p.shopId === verifiedShopId)).toBe(true);
  });

  it("12. SEO enforcement for /search: noindex metadata, X-Robots-Tag noindex/follow header, and sitemap exclusion", async () => {
    const searchMeta = await generateSearchMetadata({
      searchParams: Promise.resolve({ q: "22K Necklace" }),
    });
    expect(searchMeta.robots).toMatchObject({
      index: false,
      follow: true,
      googleBot: { index: false, follow: true },
    });
    expect(searchMeta.alternates?.canonical).toBe(`${getSiteUrl()}/search`);

    expect(getXRobotsTagForPath("/search")).toBe("noindex, follow");
    expect(getXRobotsTagForPath("/search/something")).toBe("noindex, follow");

    const sitemap = await buildSitemapEntries(db, "https://marketplace.swarnasetu.in");
    expect(sitemap.some((e) => e.url.includes("/search"))).toBe(false);
  });

  it("13. Media gateway requires BOTH verified shop verificationStatus AND active sellingStatus for public access", async () => {
    const supabaseAdmin = createAdminClient();
    const { data: bucket } = await supabaseAdmin.storage.getBucket("product-images");
    if (!bucket) {
      await supabaseAdmin.storage.createBucket("product-images", {
        public: false,
        allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      });
    }

    const unverifiedKey = `shops/${pendingShopId}/products/${prodPendingShopId}/${runTag}-unverified.png`;
    const verifiedKey = `shops/${verifiedShopId}/products/${prodAnchorId}/${runTag}-verified.png`;
    uploadedStorageKeys.push(unverifiedKey, verifiedKey);

    const [up1, up2] = await Promise.all([
      supabaseAdmin.storage
        .from("product-images")
        .upload(unverifiedKey, VALID_1X1_PNG_BYTES, { contentType: "image/png", upsert: true }),
      supabaseAdmin.storage
        .from("product-images")
        .upload(verifiedKey, VALID_1X1_PNG_BYTES, { contentType: "image/png", upsert: true }),
    ]);
    expect(up1.error).toBeNull();
    expect(up2.error).toBeNull();

    await db.productImage.createMany({
      data: [
        {
          productId: prodPendingShopId,
          storagePath: `/api/media/${unverifiedKey}`,
          altText: "Unverified showroom test photo",
          sortOrder: 0,
          isPrimary: true,
        },
        {
          productId: prodAnchorId,
          storagePath: `/api/media/${verifiedKey}`,
          altText: "Verified showroom test photo",
          sortOrder: 0,
          isPrimary: true,
        },
      ],
    });

    // Edge case: shop has sellingStatus='active' yet verificationStatus='submitted' -> must remain private!
    await db.shop.update({
      where: { id: pendingShopId },
      data: { sellingStatus: "active" },
    });

    const unverifiedReq = new NextRequest(`http://localhost/api/media/${unverifiedKey}`);
    const unverifiedSegments = unverifiedKey.split("/");

    try {
      mockSession(null);
      const resUnauth = await mediaRouteGET(unverifiedReq, {
        params: Promise.resolve({ path: unverifiedSegments }),
      });
      expect(resUnauth.status).toBe(401);

      mockSession(sessionB);
      const resOtherUser = await mediaRouteGET(unverifiedReq, {
        params: Promise.resolve({ path: unverifiedSegments }),
      });
      expect(resOtherUser.status).toBe(403);

      const pendingOwnerSession: AppSession = {
        ...sessionA,
        shopMemberships: [
          {
            id: randomUUID(),
            shopId: pendingShopId,
            role: "owner",
            status: "active",
            shop: {
              id: pendingShopId,
              slug: `d6-pending-${runTag}`,
              displayName: `Pending Showroom ${runTag}`,
              verificationStatus: "submitted",
              sellingStatus: "active",
            },
          },
        ],
      };
      mockSession(pendingOwnerSession);
      const resOwner = await mediaRouteGET(unverifiedReq, {
        params: Promise.resolve({ path: unverifiedSegments }),
      });
      expect(resOwner.status).toBe(200);
      expect(resOwner.headers.get("cache-control")).toBe("private, no-store");
    } finally {
      await db.shop.update({
        where: { id: pendingShopId },
        data: { sellingStatus: "pending" },
      });
    }

    // Verified + active showroom + active product -> public 200 cacheable
    mockSession(null);
    const verifiedReq = new NextRequest(`http://localhost/api/media/${verifiedKey}`);
    const resVerifiedPublic = await mediaRouteGET(verifiedReq, {
      params: Promise.resolve({ path: verifiedKey.split("/") }),
    });
    expect(resVerifiedPublic.status).toBe(200);
    expect(resVerifiedPublic.headers.get("cache-control")).toBe("public, max-age=300");

    // Traversal attempt rejected cleanly
    const resTraversal = await mediaRouteGET(verifiedReq, {
      params: Promise.resolve({ path: ["shops", "..", "etc", "passwd.png"] }),
    });
    expect(resTraversal.status).toBe(400);
  });

  it("14. Parameterized /shops/[slug]?... sets noindex/follow + clean canonical, and inactive/orphaned /category/[slug] triggers 404/noindex", async () => {
    const cleanShopMeta = await generateShopMetadata({
      params: Promise.resolve({ slug: verifiedShopSlug }),
      searchParams: Promise.resolve({}),
    });
    expect(cleanShopMeta.robots).toEqual({ index: true, follow: true });
    expect(cleanShopMeta.alternates?.canonical).toBe(
      `${getSiteUrl()}/shops/${verifiedShopSlug}`
    );

    const filteredShopMeta = await generateShopMetadata({
      params: Promise.resolve({ slug: verifiedShopSlug }),
      searchParams: Promise.resolve({ purity: "916", page: "2" }),
    });
    expect(filteredShopMeta.robots).toEqual({ index: false, follow: true });
    expect(filteredShopMeta.alternates?.canonical).toBe(
      `${getSiteUrl()}/shops/${verifiedShopSlug}`
    );

    // Inactive parent & orphaned child categories return noindex metadata and trigger notFound()
    const orphanedCatMeta = await generateCategoryMetadata({
      params: Promise.resolve({ slug: catOrphanedChildSlug }),
    });
    expect(orphanedCatMeta.robots).toMatchObject({ index: false, follow: false });

    await expect(
      CategoryDetailPage({
        params: Promise.resolve({ slug: catOrphanedChildSlug }),
      })
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("15. Server-backed wishlist pagination returns disjoint pages with full activeIds and accurate counts", async () => {
    mockSession(sessionA);
    await db.customerWishlistItem.deleteMany({ where: { userId: userAId } });

    await toggleWishlistAction(prodAnchorId);
    await toggleWishlistAction(prodMidId);
    await toggleWishlistAction(prodEarringId);

    const page1 = await getMyWishlistAction({ page: 1, limit: 2 });
    expect(page1.success).toBe(true);
    if (!page1.success) return;

    expect(page1.data.items).toHaveLength(2);
    expect(page1.data.totalCount).toBe(3);
    expect(page1.data.page).toBe(1);
    expect(page1.data.limit).toBe(2);
    expect(page1.data.totalPages).toBe(2);
    expect(page1.data.activeIds).toHaveLength(3);

    const page2 = await getMyWishlistAction({ page: 2, limit: 2 });
    expect(page2.success).toBe(true);
    if (!page2.success) return;

    expect(page2.data.items).toHaveLength(1);
    expect(page2.data.totalCount).toBe(3);
    expect(page2.data.page).toBe(2);
    expect(page2.data.totalPages).toBe(2);
    expect(page2.data.activeIds).toHaveLength(3);

    const page1Ids = new Set(page1.data.items.map((p) => p.id));
    expect(page1Ids.has(page2.data.items[0].id)).toBe(false);
    expect(new Set([...page1Ids, page2.data.items[0].id]).size).toBe(3);
  });
});

