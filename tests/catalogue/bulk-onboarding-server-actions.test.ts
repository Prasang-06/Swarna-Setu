import { randomUUID } from "node:crypto";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => {
  const createdProducts: Array<Record<string, unknown>> = [];
  const createdPricingProfiles: Array<Record<string, unknown>> = [];
  const createdPriceSnapshots: Array<Record<string, unknown>> = [];
  const createdInventories: Array<Record<string, unknown>> = [];
  const createdInventoryMovements: Array<Record<string, unknown>> = [];
  const createdImages: Array<Record<string, unknown>> = [];
  const createdOrders: Array<Record<string, unknown>> = [];
  const createdAuditLogs: Array<Record<string, unknown>> = [];
  const storageUploads: Array<{ path: string; contentType: string; bytesLen: number }> = [];

  const shopIdA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const shopIdB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const branchIdA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const actorUserId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

  return {
    shopIdA,
    shopIdB,
    branchIdA,
    actorUserId,
    createdProducts,
    createdPricingProfiles,
    createdPriceSnapshots,
    createdInventories,
    createdInventoryMovements,
    createdImages,
    createdOrders,
    createdAuditLogs,
    storageUploads,
    resetAll() {
      createdProducts.length = 0;
      createdPricingProfiles.length = 0;
      createdPriceSnapshots.length = 0;
      createdInventories.length = 0;
      createdInventoryMovements.length = 0;
      createdImages.length = 0;
      createdOrders.length = 0;
      createdAuditLogs.length = 0;
      storageUploads.length = 0;
    },
    getCurrentSession: vi.fn(),
  };
});

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentSession: mocks.getCurrentSession,
  };
});

vi.mock("@/lib/auth/action-auth", () => ({
  assertAuthenticatedUser: vi.fn(async () => {
    const s = await mocks.getCurrentSession();
    if (!s) throw new Error("Unauthenticated");
    return s;
  }),
  assertShopMember: vi.fn(async (shopId: string) => {
    const s = await mocks.getCurrentSession();
    if (!s) throw new Error("Unauthenticated");
    const m = s.shopMemberships.find((x: { shopId: string }) => x.shopId === shopId);
    if (!m) throw new Error("Forbidden");
    return s;
  }),
  assertOperationPermission: vi.fn(async (shopId: string) => {
    const s = await mocks.getCurrentSession();
    if (!s) throw new Error("Unauthenticated");
    const m = s.shopMemberships.find((x: { shopId: string }) => x.shopId === shopId);
    if (!m) {
      const { ForbiddenError } = await import("@/lib/errors/app-error");
      throw new ForbiddenError("Tenant access denied");
    }
    return s;
  }),
}));

vi.mock("@/lib/subscriptions/entitlements", () => ({
  assertCanCreateProduct: vi.fn(async () => {}),
  assertCanBulkImport: vi.fn(async () => {}),
}));

vi.mock("@/lib/inventory/policy", () => ({
  getCatalogueInventoryPolicy: vi.fn(async () => ({
    lowStockThresholdDefault: 2,
    requireModerationBeforePublish: false,
    requireCategoryForPublish: false,
    requireImageForPublish: false,
    allowPublicDisplayWhenOutOfStock: true,
    autoDeriveAvailabilityFromInventory: true,
    policyStatus: "active",
  })),
}));

vi.mock("@/lib/pricing/policy", () => ({
  getPricingPolicy: vi.fn(async () => ({
    activeProviderCode: "manual_admin_fallback",
    providerLicenseConfirmed: false,
    rateSelectionSession: "morning",
    taxRule: { taxLabel: "GST", taxRatePercent: "3.00", displayMode: "exclusive" },
    cityAdjustment: { enabled: false, cityName: "Nagpur", adjustmentPerGram24k: "0" },
    wastagePolicy: { enabled: true, allowedTypes: ["none", "percentage", "fixed"], maxPercentLimit: 25 },
    manualOverridePolicy: { allowSellerManualPrice: true, requireOverrideReason: false, maxDeltaFromCalculatedPercent: null },
    staleAfterHours: 24,
    defaultCurrency: "INR",
  })),
}));

vi.mock("@/lib/taxonomy/server", () => ({
  loadTaxonomyCatalog: vi.fn(async () => ({
    nodes: [
      { id: "cat-rings", parentId: null, name: "Rings", slug: "rings", taxonomyLevel: "category", isActive: true, sortOrder: 1, imageUrl: null, description: null },
    ],
    nodeMap: new Map([
      ["cat-rings", { id: "cat-rings", parentId: null, name: "Rings", slug: "rings", taxonomyLevel: "category", isActive: true, sortOrder: 1, imageUrl: null, description: null }],
    ]),
    bindings: [],
    definitions: [],
    defMap: new Map(),
  })),
  persistValidatedAttributeValues: vi.fn(async () => {}),
  resolveEffectiveAttributesForNode: vi.fn(() => []),
  serializeProductTaxonomyData: vi.fn(() => ({ taxonomy: undefined, typedAttributes: [] })),
  getProductExistingAttributeRecords: vi.fn(async () => []),
  loadPublicTaxonomyTreeWithCounts: vi.fn(async () => ({ flatWithCounts: [] })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({
    storage: {
      getBucket: vi.fn(async () => ({ data: { name: "product-images" }, error: null })),
      createBucket: vi.fn(async () => ({ data: {}, error: null })),
      from: vi.fn(() => ({
        upload: vi.fn(async (path: string, bytes: Uint8Array, opts: { contentType: string }) => {
          mocks.storageUploads.push({ path, contentType: opts.contentType, bytesLen: bytes.byteLength });
          return { data: { path }, error: null };
        }),
        remove: vi.fn(async () => ({ data: [], error: null })),
      })),
    },
  })),
}));

vi.mock("@/lib/notifications/service", () => ({
  dispatchMarketplaceNotification: vi.fn(async () => {}),
  dispatchShopStaffNotification: vi.fn(async () => {}),
}));

vi.mock("@/lib/analytics/events", () => ({
  trackTrustedServerAnalyticsEvent: vi.fn(async () => {}),
}));

vi.mock("@/lib/db", () => {
  const mockTx = {
    $queryRawUnsafe: vi.fn(async (_sql: string, shopId: string, candidateSku: string) => {
      return mocks.createdProducts
        .filter(
          (p) =>
            p.shopId === shopId &&
            typeof p.sku === "string" &&
            p.sku.toLowerCase() === candidateSku.toLowerCase()
        )
        .map((p) => ({ id: p.id, title: p.title }));
    }),
    product: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const created = { id: randomUUID(), ...data };
        mocks.createdProducts.push(created);
        return created;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const prod = mocks.createdProducts.find((p) => p.id === where.id);
        if (!prod) return null;
        return {
          ...prod,
          shop: {
            id: prod.shopId,
            displayName: "Dhoraji Jewellers",
            slug: "dhoraji-jewellers",
            verificationStatus: "verified",
            sellingStatus: "active",
            deliveryEnabled: false,
          },
          pricingProfile: mocks.createdPricingProfiles.find((pr) => pr.productId === prod.id) ?? null,
          priceSnapshots: mocks.createdPriceSnapshots.filter((s) => s.productId === prod.id && s.isCurrent),
        };
      }),
      findFirst: vi.fn(async () => null),
    },
    productPricingProfile: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date();
        const profile = { id: randomUUID(), createdAt: now, updatedAt: now, ...data };
        mocks.createdPricingProfiles.push(profile);
        return profile;
      }),
    },
    productPriceSnapshot: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const snap = { id: randomUUID(), createdAt: new Date(), ...data };
        mocks.createdPriceSnapshots.push(snap);
        return snap;
      }),
    },
    productInventory: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const inv = { id: randomUUID(), ...data };
        mocks.createdInventories.push(inv);
        return inv;
      }),
      findFirst: vi.fn(async ({ where }: { where: { productId: string; shopId: string } }) => {
        return (
          mocks.createdInventories.find(
            (i) => i.productId === where.productId && i.shopId === where.shopId
          ) ?? null
        );
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { quantityReserved?: { increment: number } } }) => {
        const inv = mocks.createdInventories.find((i) => i.id === where.id);
        if (inv && data.quantityReserved?.increment) {
          inv.quantityReserved = Number(inv.quantityReserved || 0) + data.quantityReserved.increment;
        }
        return inv;
      }),
    },
    inventoryMovement: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const mov = { id: randomUUID(), ...data };
        mocks.createdInventoryMovements.push(mov);
        return mov;
      }),
    },
    productImage: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const img = { id: randomUUID(), createdAt: new Date(), ...data };
        mocks.createdImages.push(img);
        return img;
      }),
    },
    shopBranch: {
      findFirst: vi.fn(async ({ where }: { where: { shopId: string } }) => ({
        id: mocks.branchIdA,
        shopId: where.shopId,
        name: "Main Showroom",
        address: "Dharampeth, Nagpur",
        locality: "Dharampeth",
        isPrimary: true,
        status: "active",
      })),
    },
    order: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date();
        const rawItems = Array.isArray((data.items as { create?: unknown[] })?.create)
          ? (data.items as { create: Array<Record<string, unknown>> }).create
          : [(data.items as { create: Record<string, unknown> }).create];
        const ord = {
          ...data,
          id: randomUUID(),
          createdAt: now,
          updatedAt: now,
          version: 1,
          shop: { id: data.shopId, displayName: "Dhoraji Jewellers", slug: "dhoraji-jewellers" },
          branch: { id: mocks.branchIdA, name: "Main Showroom", address: "Dharampeth, Nagpur" },
          items: rawItems.map((it) => ({ id: randomUUID(), createdAt: now, ...it })),
          statusHistory: [],
          payments: [],
          deliveryDetails: null,
          shipments: [],
        };
        mocks.createdOrders.push(ord);
        return ord;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        mocks.createdAuditLogs.push(data);
        return data;
      }),
    },
    platformSetting: {
      findUnique: vi.fn(async () => null),
    },
  };

  const dbObj = {
    $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
    shop: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        verificationStatus: "verified",
        sellingStatus: "active",
      })),
    },
    shopBranch: mockTx.shopBranch,
    product: {
      findMany: vi.fn(async ({ where }: { where: { shopId: string } }) => {
        return mocks.createdProducts
          .filter((p) => p.shopId === where.shopId)
          .map((p) => ({
            id: p.id,
            sku: p.sku,
            title: p.title,
            metadata: p.metadata ?? {},
            images: mocks.createdImages.filter((i) => i.productId === p.id),
          }));
      }),
    },
    order: mockTx.order,
    auditLog: mockTx.auditLog,
    platformSetting: mockTx.platformSetting,
  };

  return { db: dbObj };
});

import {
  CATALOGUE_IMPORT_TEMPLATE_HEADERS,
  validateCatalogueImport,
} from "@/lib/catalogue/csv-import";
import { executeBulkCatalogueImportBatchAction } from "@/actions/catalogue";
import { processBulkProductImagesForShop } from "@/lib/catalogue/bulk-image-upload";
import { checkoutProductAction } from "@/actions/orders";

const VALID_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

describe("Bulk Onboarding + Stock Reservation + Tenant Isolation Server Actions (Mocked DB)", () => {
  beforeEach(() => {
    mocks.resetAll();
    vi.unstubAllEnvs();
    mocks.getCurrentSession.mockResolvedValue({
      user: { id: mocks.actorUserId, email: "seller@dhoraji.in", phone: "9822011223" },
      profile: {
        id: mocks.actorUserId,
        displayName: "Dhoraji Owner",
        email: "seller@dhoraji.in",
        phone: "9822011223",
        accountStatus: "active",
      },
      shopMemberships: [
        {
          id: "mem-1",
          shopId: mocks.shopIdA,
          role: "owner",
          status: "active",
          shop: {
            id: mocks.shopIdA,
            slug: "dhoraji-jewellers",
            displayName: "Dhoraji Jewellers",
            verificationStatus: "verified",
            sellingStatus: "active",
          },
        },
      ],
      platformRoles: [],
    });
  });

  it("imports 100 products across 4 batches of 25, attaches SKU photos, reserves inventory, and enforces production payment safety", async () => {
    const lines = [CATALOGUE_IMPORT_TEMPLATE_HEADERS.join(",")];
    for (let i = 1; i <= 100; i++) {
      const sku = `DJ${String(i).padStart(3, "0")}`;
      lines.push(
        `${sku},Dhoraji Ring ${i},rings,,Artificial Brass,,,,Kundan,Festive ring ${i},1499,manual_fixed,5,available,DIRECT_PURCHASE,collect_only,No,${sku}_1.jpg,draft`
      );
    }

    const preview = validateCatalogueImport(lines.join("\n"), { forceDraft: true });
    expect(preview.validCount).toBe(100);

    for (let b = 0; b < 4; b++) {
      const slice = preview.stagedRecords.slice(b * 25, (b + 1) * 25);
      const res = await executeBulkCatalogueImportBatchAction(mocks.shopIdA, {
        records: slice,
        forceDraft: true,
        batchNumber: b + 1,
        totalBatches: 4,
      });
      expect(res).toMatchObject({ success: true });
      if (res.success) {
        expect(res.data.importedCount).toBe(25);
      }
    }

    expect(mocks.createdProducts).toHaveLength(100);
    expect(mocks.createdPricingProfiles).toHaveLength(100);
    expect(mocks.createdPriceSnapshots).toHaveLength(100);
    expect(mocks.createdInventories).toHaveLength(100);
    expect(mocks.createdInventoryMovements).toHaveLength(100);

    // Upload matching photos for DJ001 & DJ002 scoped strictly to Shop A
    const imgSummary = await processBulkProductImagesForShop({
      shopId: mocks.shopIdA,
      actorId: mocks.actorUserId,
      actorRole: "owner",
      files: [
        { filename: "DJ001_1.jpg", bytes: VALID_JPEG, mimeType: "image/jpeg", sizeBytes: VALID_JPEG.length },
        { filename: "DJ001_2.jpg", bytes: VALID_JPEG, mimeType: "image/jpeg", sizeBytes: VALID_JPEG.length },
        { filename: "DJ002_1.jpg", bytes: VALID_JPEG, mimeType: "image/jpeg", sizeBytes: VALID_JPEG.length },
      ],
    });
    expect(imgSummary.uploadedCount).toBe(3);
    expect(imgSummary.linkedProductsCount).toBe(2);
    expect(mocks.storageUploads.every((u) => u.path.startsWith(`shops/${mocks.shopIdA}/products/`))).toBe(true);

    // Tenant isolation check: unauthorized seller cannot bulk-import into Shop B
    const crossTenantRes = await executeBulkCatalogueImportBatchAction(mocks.shopIdB, {
      records: preview.stagedRecords.slice(0, 1),
    });
    expect(crossTenantRes.success).toBe(false);

    // Cross-shop image isolation: Shop B upload finds 0 Shop A products
    const crossShopImg = await processBulkProductImagesForShop({
      shopId: mocks.shopIdB,
      actorId: mocks.actorUserId,
      actorRole: "owner",
      files: [
        { filename: "DJ001_1.jpg", bytes: VALID_JPEG, mimeType: "image/jpeg", sizeBytes: VALID_JPEG.length },
      ],
    });
    expect(crossShopImg.uploadedCount).toBe(0);
    expect(crossShopImg.unmatchedFilenames).toEqual(["DJ001_1.jpg"]);

    // Publish first imported product and test atomic inventory reservation during Direct Buy checkout
    const firstProd = mocks.createdProducts[0];
    firstProd.status = "active";

    const orderRes = await checkoutProductAction({
      productId: firstProd.id,
      quantity: 2,
      fulfilmentType: "in_store_collection",
    });
    expect(orderRes.success).toBe(true);
    expect(mocks.createdInventories[0].quantityReserved).toBe(2);
    expect(mocks.createdOrders).toHaveLength(1);

    // Exceeding available stock (remaining = 3, ask for 4) rejects atomically
    const oversellRes = await checkoutProductAction({
      productId: firstProd.id,
      quantity: 4,
      fulfilmentType: "in_store_collection",
    });
    expect(oversellRes.success).toBe(false);

    // Production guard: without live PAYMENT_PROVIDER_KEY/SECRET, production checkout must block cleanly
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PAYMENT_PROVIDER_KEY", "");
    vi.stubEnv("PAYMENT_PROVIDER_SECRET", "");
    const prodBlocked = await checkoutProductAction({
      productId: firstProd.id,
      quantity: 1,
      fulfilmentType: "in_store_collection",
    });
    expect(prodBlocked.success).toBe(false);
    if (!prodBlocked.success) {
      expect(prodBlocked.error.code).toBe("PAYMENT_GATEWAY_NOT_CONFIGURED");
    }
  });
});
