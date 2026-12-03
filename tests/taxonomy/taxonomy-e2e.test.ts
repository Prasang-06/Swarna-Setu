import { randomUUID } from "node:crypto";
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
import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import {
  createAttributeDefinitionAction,
  createTaxonomyCategoryAction,
  deleteTaxonomyCategoryAction,
  getAdminTaxonomyWorkspaceAction,
  getCategoryAttributesAction,
  getTaxonomyTreeAction,
  listPublicFilterableAttributesAction,
  removeCategoryAttributeBindingAction,
  setAttributeOptionStatusAction,
  setTaxonomyCategoryStatusAction,
  updateAttributeDefinitionAction,
  updateTaxonomyCategoryAction,
  upsertAttributeOptionAction,
  upsertCategoryAttributeBindingAction,
} from "@/actions/taxonomy";
import {
  createProductAction,
  getPublicProductByIdAction,
  listPublicCatalogueAction,
  listShopProductsAction,
  updateProductAction,
} from "@/actions/catalogue";
import { getPublicShopBySlugAction } from "@/actions/shops";
import { submitEnquiryAction } from "@/actions/enquiries";
import { enterManualGoldRateAction, upsertProductPricingProfileAction } from "@/actions/pricing";
import { issueQuotationAction } from "@/actions/quotations";
import { recalculateProductsForRateScope } from "@/lib/pricing/recalculation-service";
import { cmpDec } from "@/lib/pricing/decimal";

const hasLiveDb = Boolean(process.env.DATABASE_URL);
const describeLive = hasLiveDb ? describe : describe.skip;

function mockSession(session: AppSession | null) {
  vi.mocked(getCurrentSession).mockResolvedValue(session);
}

describeLive("Module 05A: Product Taxonomy & Jewellery Attribute Architecture E2E Suite", () => {
  const cleanSuffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  const sellerAId = randomUUID();
  const sellerBId = randomUUID();
  const adminId = randomUUID();
  const customerId = randomUUID();

  let shopAId = "";
  let shopASlug = "";
  let shopBId = "";

  const createdCategoryIds: string[] = [];
  const createdAttributeIds: string[] = [];
  const createdRateIds: string[] = [];

  let sellerASession!: AppSession;
  let sellerBSession!: AppSession;
  let adminSession!: AppSession;
  let customerSession!: AppSession;

  let customRootId = "";
  let customSubId = "";
  let customPtId = "";
  let unusedCatId = "";
  let customPublicAttrId = "";
  let customPrivateAttrId = "";

  let ringProductId = "";
  let saajProductId = "";
  let silverProductId = "";

  beforeAll(async () => {
    const users = [
      { id: sellerAId, email: `tax.sellerA.${cleanSuffix}@example.com`, name: "Taxonomy Seller A" },
      { id: sellerBId, email: `tax.sellerB.${cleanSuffix}@example.com`, name: "Taxonomy Seller B" },
      { id: adminId, email: `tax.admin.${cleanSuffix}@example.com`, name: "Taxonomy Admin" },
      { id: customerId, email: `tax.customer.${cleanSuffix}@example.com`, name: "Taxonomy Customer" },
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

    await db.platformRoleAssignment.upsert({
      where: { userId_roleCode: { userId: adminId, roleCode: "super_admin" } },
      update: { revokedAt: null },
      create: { userId: adminId, roleCode: "super_admin" },
    });

    shopASlug = `tax-shop-a-${cleanSuffix}`;
    const shopA = await db.shop.create({
      data: {
        slug: shopASlug,
        displayName: "Aurivon Taxonomy Showroom A",
        sellingStatus: "active",
        verificationStatus: "verified",
        locality: "Dharampeth, Nagpur",
      },
    });
    shopAId = shopA.id;

    const shopB = await db.shop.create({
      data: {
        slug: `tax-shop-b-${cleanSuffix}`,
        displayName: "Aurivon Isolated Showroom B",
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
        {
          id: memA.id,
          shopId: shopAId,
          role: "owner",
          status: "active",
          shop: {
            id: shopAId,
            slug: shopA.slug,
            displayName: shopA.displayName,
            verificationStatus: "verified",
            sellingStatus: "active",
          },
        },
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

    adminSession = {
      user: { id: adminId, email: users[2].email },
      profile: {
        id: adminId,
        displayName: users[2].name,
        email: users[2].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: ["super_admin"],
    };

    customerSession = {
      user: { id: customerId, email: users[3].email },
      profile: {
        id: customerId,
        displayName: users[3].name,
        email: users[3].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };
  });

  afterAll(async () => {
    try {
      const shopIds = [shopAId, shopBId].filter(Boolean);
      if (shopIds.length > 0) {
        await db.quotation.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.enquiry.deleteMany({ where: { shopId: { in: shopIds } } });
      }
      if (createdRateIds.length > 0) {
        await db.productPriceSnapshot.deleteMany({ where: { rateRecordId: { in: createdRateIds } } });
      }
      if (shopIds.length > 0) {
        await db.productPriceSnapshot.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.productPricingProfile.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.product.deleteMany({ where: { shopId: { in: shopIds } } });
      }
      if (createdRateIds.length > 0) {
        await db.goldRateRecord.deleteMany({ where: { id: { in: createdRateIds } } });
        await recalculateProductsForRateScope(db, { metalType: "gold", purityCode: "916" });
      }
      // Remove child-first so trigger/FK order succeeds cleanly
      for (const cid of [...createdCategoryIds].reverse()) {
        await db.categoryAttribute.deleteMany({ where: { categoryId: cid } });
        await db.category.deleteMany({ where: { id: cid } });
      }
      if (createdAttributeIds.length > 0) {
        await db.productAttributeValue.deleteMany({
          where: { attributeId: { in: createdAttributeIds } },
        });
        await db.categoryAttribute.deleteMany({
          where: { attributeId: { in: createdAttributeIds } },
        });
        await db.attributeDefinition.deleteMany({
          where: { id: { in: createdAttributeIds } },
        });
      }
      if (shopIds.length > 0) {
        await db.shopMembership.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shop.updateMany({
          where: { id: { in: shopIds } },
          data: { sellingStatus: "suspended", verificationStatus: "rejected" },
        });
        for (const sid of shopIds) {
          const shopAuditCount = await db.auditLog.count({ where: { shopId: sid } });
          if (shopAuditCount === 0) {
            await db.shop.delete({ where: { id: sid } }).catch(() => {});
          }
        }
      }
      const userIds = [sellerAId, sellerBId, adminId, customerId];
      await db.platformRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
      await db.profile.updateMany({
        where: { id: { in: userIds } },
        data: { accountStatus: "suspended" },
      });
      for (const uid of userIds) {
        const hasAudit = await db.auditLog.count({ where: { actorId: uid } });
        if (hasAudit === 0) {
          await db.profile.delete({ where: { id: uid } }).catch(() => {});
          await db.$executeRawUnsafe(`DELETE FROM auth.users WHERE id = '${uid}';`).catch(() => {});
        }
      }
    } catch (cleanupErr) {
      console.error("Taxonomy E2E cleanup warning:", cleanupErr);
    }
  });

  it("1. Exposes seeded 3-level taxonomy tree, major pillars, and multi-level inherited attribute schemas", async () => {
    mockSession(null);
    const treeRes = await getTaxonomyTreeAction();
    expect(treeRes.success).toBe(true);
    if (!treeRes.success) return;

    const rootSlugs = new Set(treeRes.data.roots.map((r) => r.slug));
    expect(rootSlugs.has("necklaces")).toBe(true);
    expect(rootSlugs.has("rings")).toBe(true);
    expect(rootSlugs.has("diamond-jewellery")).toBe(true);
    expect(rootSlugs.has("silver-jewellery")).toBe(true);
    expect(rootSlugs.has("precious-stone-jewellery")).toBe(true);
    expect(rootSlugs.has("fashion-contemporary-jewellery")).toBe(true);

    const saajNode = treeRes.data.nodes.find((n) => n.slug === "kolhapuri-saaj");
    const solitaireNode = treeRes.data.nodes.find((n) => n.slug === "solitaire-ring");
    const fashionNode = treeRes.data.nodes.find((n) => n.slug === "fashion-statement-piece");
    expect(saajNode?.taxonomyLevel).toBe("product_type");
    expect(solitaireNode?.taxonomyLevel).toBe("product_type");
    expect(fashionNode?.taxonomyLevel).toBe("product_type");

    const saajSchemaRes = await getCategoryAttributesAction(saajNode!.id);
    expect(saajSchemaRes.success).toBe(true);
    if (saajSchemaRes.success) {
      expect(saajSchemaRes.data.taxonomy.displayPath).toBe("Necklaces › Heritage Necklaces › Kolhapuri Saaj");
      const metal = saajSchemaRes.data.effectiveAttributes.find(
        (ea) => ea.attribute.code === "metal_type"
      );
      expect(metal?.inherited).toBe(true);
      expect(saajSchemaRes.data.legacyIncompatibleAttributes).toEqual([]);
    }

    const fashionSchemaRes = await getCategoryAttributesAction(fashionNode!.id);
    expect(fashionSchemaRes.success).toBe(true);
    if (fashionSchemaRes.success) {
      const purityRule = fashionSchemaRes.data.effectiveAttributes.find(
        (ea) => ea.attribute.code === "purity"
      );
      expect(purityRule?.isRequired ?? false).toBe(false);
    }

    const filterableRes = await listPublicFilterableAttributesAction();
    expect(filterableRes.success).toBe(true);
    if (filterableRes.success) {
      expect(filterableRes.data.some((d) => d.code === "purity")).toBe(true);
    }
  });

  it("2. Blocks non-admin Server Action writes & enforces PostgreSQL RLS / privilege hardening", async () => {
    // Customer and Seller MUST NOT mutate global taxonomy or attribute governance
    mockSession(customerSession);
    const custWs = await getAdminTaxonomyWorkspaceAction();
    expect(custWs.success).toBe(false);
    if (!custWs.success) expect(custWs.error.code).toBe("FORBIDDEN");

    const custCreateCat = await createTaxonomyCategoryAction({
      name: "Illegal Customer Category",
      slug: `bad-cat-${cleanSuffix}`,
      taxonomyLevel: "category",
    });
    expect(custCreateCat.success).toBe(false);
    if (!custCreateCat.success) expect(custCreateCat.error.code).toBe("FORBIDDEN");

    mockSession(sellerASession);
    const sellerCreateAttr = await createAttributeDefinitionAction({
      code: `illegal_${cleanSuffix}`,
      label: "Illegal Seller Attr",
      attributeGroup: "characteristics",
      dataType: "text",
    });
    expect(sellerCreateAttr.success).toBe(false);
    if (!sellerCreateAttr.success) expect(sellerCreateAttr.error.code).toBe("FORBIDDEN");

    // Direct SQL privilege & FORCE RLS verification for anon/authenticated roles
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE anon;`);
      await expect(
        tx.$executeRawUnsafe(
          `INSERT INTO public.attribute_definitions (code, label, attribute_group, data_type) VALUES ('anon_bypass_${cleanSuffix}', 'Bypass', 'physical', 'text');`
        )
      ).rejects.toThrow();
    });

    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE anon;`);
      await expect(
        tx.$executeRawUnsafe(
          `INSERT INTO public.categories (name, slug, taxonomy_level) VALUES ('Anon Cat', 'anon-cat-${cleanSuffix}', 'category');`
        )
      ).rejects.toThrow();
    });

    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated;`);
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claim.sub', '${sellerASession.user.id}', true);`
      );
      await expect(
        tx.$executeRawUnsafe(
          `INSERT INTO public.product_attribute_values (product_id, attribute_id, value_text) VALUES ('${randomUUID()}', '${randomUUID()}', 'bypass');`
        )
      ).rejects.toThrow();
    });
  });

  it("3. Governs Admin taxonomy CRUD: 3-level hierarchy, cycle/depth/scoped-name checks, safe deletion, and audit logs", async () => {
    mockSession(adminSession);

    const rootRes = await createTaxonomyCategoryAction({
      name: `Custom Artisan Collection ${cleanSuffix}`,
      slug: `artisan-col-${cleanSuffix}`,
      taxonomyLevel: "category",
      sortOrder: 900,
    });
    expect(rootRes.success).toBe(true);
    if (!rootRes.success) return;
    customRootId = rootRes.data.id;
    createdCategoryIds.push(customRootId);

    const subRes = await createTaxonomyCategoryAction({
      name: "Hand-Forged Pieces",
      slug: `hand-forged-${cleanSuffix}`,
      taxonomyLevel: "subcategory",
      parentId: customRootId,
      sortOrder: 901,
    });
    expect(subRes.success).toBe(true);
    if (!subRes.success) return;
    customSubId = subRes.data.id;
    createdCategoryIds.push(customSubId);

    // Same subcategory name under SAME parent must conflict
    const dupSibling = await createTaxonomyCategoryAction({
      name: "hand-forged pieces",
      slug: `hand-forged-dup-${cleanSuffix}`,
      taxonomyLevel: "subcategory",
      parentId: customRootId,
    });
    expect(dupSibling.success).toBe(false);
    if (!dupSibling.success) expect(dupSibling.error.code).toBe("CONFLICT");

    // Same child name under a DIFFERENT root category must succeed
    const otherRoot = await createTaxonomyCategoryAction({
      name: `Unused Root ${cleanSuffix}`,
      slug: `unused-root-${cleanSuffix}`,
      taxonomyLevel: "category",
      sortOrder: 950,
    });
    expect(otherRoot.success).toBe(true);
    if (!otherRoot.success) return;
    unusedCatId = otherRoot.data.id;

    const sameNameDifferentParent = await createTaxonomyCategoryAction({
      name: "Hand-Forged Pieces",
      slug: `other-hand-forged-${cleanSuffix}`,
      taxonomyLevel: "subcategory",
      parentId: unusedCatId,
    });
    expect(sameNameDifferentParent.success).toBe(true);
    if (sameNameDifferentParent.success) {
      createdCategoryIds.push(sameNameDifferentParent.data.id);
    }

    const ptRes = await createTaxonomyCategoryAction({
      name: "Hammered Kada",
      slug: `hammered-kada-${cleanSuffix}`,
      taxonomyLevel: "product_type",
      parentId: customSubId,
      sortOrder: 902,
    });
    expect(ptRes.success).toBe(true);
    if (!ptRes.success) return;
    customPtId = ptRes.data.id;
    createdCategoryIds.push(customPtId);

    // 4th level child under product_type must fail
    const fourthLevel = await createTaxonomyCategoryAction({
      name: "Too Deep Child",
      slug: `too-deep-${cleanSuffix}`,
      taxonomyLevel: "product_type",
      parentId: customPtId,
    });
    expect(fourthLevel.success).toBe(false);

    // Cycle check: setting root's parentId to descendant must fail
    const cycleRes = await updateTaxonomyCategoryAction(customRootId, {
      parentId: customSubId,
      taxonomyLevel: "subcategory",
    });
    expect(cycleRes.success).toBe(false);

    // Safe deletion: parent node with children cannot be deleted
    const deleteInUse = await deleteTaxonomyCategoryAction(customRootId);
    expect(deleteInUse.success).toBe(false);
    if (!deleteInUse.success) expect(deleteInUse.error.code).toBe("CONFLICT");

    // Unused leaf node (clean up child first) can be deleted
    if (sameNameDifferentParent.success) {
      const delChild = await deleteTaxonomyCategoryAction(sameNameDifferentParent.data.id);
      expect(delChild.success).toBe(true);
    }
    const delUnusedRoot = await deleteTaxonomyCategoryAction(unusedCatId);
    expect(delUnusedRoot.success).toBe(true);

    // Admin creates custom public + non-public attributes, options, and binds with inheritance
    const pubAttrRes = await createAttributeDefinitionAction({
      code: `tax_clasp_${cleanSuffix}`,
      label: "Custom Clasp Mechanism",
      attributeGroup: "characteristics",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      initialOptions: [
        { value: "screw_lock", label: "Screw Lock", sortOrder: 1, isActive: true },
        { value: "retired_latch", label: "Retired Latch", sortOrder: 2, isActive: true },
      ],
    });
    expect(pubAttrRes.success).toBe(true);
    if (!pubAttrRes.success) return;
    customPublicAttrId = pubAttrRes.data.id;
    createdAttributeIds.push(customPublicAttrId);

    const privAttrRes = await createAttributeDefinitionAction({
      code: `tax_internal_${cleanSuffix}`,
      label: "Internal Showroom Vault Bin",
      attributeGroup: "characteristics",
      dataType: "text",
      isFilterable: false,
      isPublic: false,
    });
    expect(privAttrRes.success).toBe(true);
    if (!privAttrRes.success) return;
    customPrivateAttrId = privAttrRes.data.id;
    createdAttributeIds.push(customPrivateAttrId);

    // Bind public attribute to customSub with inheritToChildren=true, verify inherited on customPt
    const bindRes = await upsertCategoryAttributeBindingAction({
      categoryId: customSubId,
      attributeId: customPublicAttrId,
      isRequired: true,
      inheritToChildren: true,
      displayOrder: 5,
      isActive: true,
    });
    expect(bindRes.success).toBe(true);

    const privBindRes = await upsertCategoryAttributeBindingAction({
      categoryId: customPtId,
      attributeId: customPrivateAttrId,
      isRequired: false,
      inheritToChildren: false,
      displayOrder: 6,
      isActive: true,
    });
    expect(privBindRes.success).toBe(true);

    const effCustomPt = await getCategoryAttributesAction(customPtId);
    expect(effCustomPt.success).toBe(true);
    if (effCustomPt.success) {
      const clasp = effCustomPt.data.effectiveAttributes.find(
        (e) => e.attribute.id === customPublicAttrId
      );
      expect(clasp?.inherited).toBe(true);
      expect(clasp?.isRequired).toBe(true);
    }

    // Verify audit logs captured admin taxonomy actions
    const logs = await db.auditLog.findMany({
      where: {
        entityId: { in: [customRootId, customPublicAttrId] },
      },
      select: { action: true },
    });
    expect(logs.some((l) => l.action === "taxonomy.category.create")).toBe(true);
    expect(logs.some((l) => l.action === "taxonomy.attribute.create")).toBe(true);
  });

  it("4. Enforces typed attribute validation, inactive option/category rules, non-destructive switching & cross-tenant isolation", async () => {
    const treeRes = await getTaxonomyTreeAction();
    expect(treeRes.success).toBe(true);
    if (!treeRes.success) return;

    const solitaireRing = treeRes.data.nodes.find((n) => n.slug === "solitaire-ring")!;
    const goldBangle = treeRes.data.nodes.find((n) => n.slug === "gold-bangle")!;
    const kolhapuriSaaj = treeRes.data.nodes.find((n) => n.slug === "kolhapuri-saaj")!;
    const silverJewellery = treeRes.data.nodes.find((n) => n.slug === "925-silver-jewellery")!;

    mockSession(sellerASession);

    // Missing required 'stone_weight' on solitaire-ring fails cleanly
    const missingReq = await createProductAction(shopAId, {
      title: `Missing Carat Solitaire ${cleanSuffix}`,
      categoryId: solitaireRing.id,
      status: "active",
      availabilityStatus: "available",
      attributeValues: {
        metal_type: "Gold",
        purity: "18K",
        stone_type: "Natural Diamond",
        ring_size: "14",
        // stone_weight intentionally omitted!
      },
    });
    expect(missingReq.success).toBe(false);
    if (!missingReq.success) {
      expect(missingReq.error.message).toMatch(/Stone Weight/i);
    }

    // Valid full creation with all attribute data types
    const ringCreate = await createProductAction(shopAId, {
      title: `VVS1 Solitaire Platinum Band ${cleanSuffix}`,
      categoryId: solitaireRing.id,
      sku: `TAX-RNG-${cleanSuffix}`,
      grossWeight: 5.8,
      netWeight: 5.4,
      status: "active",
      availabilityStatus: "available",
      attributeValues: {
        metal_type: "Gold",
        purity: "18K",
        metal_colour: "White",
        hallmark: "BIS 750",
        huid: "a1b2c3",
        stone_type: "Natural Diamond",
        stone_weight: { value: 0.75, unit: "ct" },
        stone_clarity: "VVS1",
        stone_colour: "D-F",
        stone_certification: "GIA",
        certified_natural_stones: true,
        ring_size: "14",
        is_resizable: true,
        occasion: ["Engagement", "Bridal"],
        assay_certificate_date: "2026-09-12",
      },
    });
    expect(ringCreate.success).toBe(true);
    if (!ringCreate.success) return;
    ringProductId = ringCreate.data.id;
    expect(ringCreate.data.taxonomy?.displayPath).toBe("Rings › Engagement & Solitaire Rings › Solitaire Ring");
    expect(ringCreate.data.typedAttributes?.find((a) => a.code === "huid")?.value).toBe("A1B2C3");
    expect(ringCreate.data.typedAttributes?.find((a) => a.code === "stone_weight")?.displayValue).toBe(
      "0.75 ct"
    );

    // Cross-tenant Seller B MUST be blocked from editing Seller A product OR inspecting Seller A schema preview
    mockSession(sellerBSession);
    const crossTenantEdit = await updateProductAction(shopAId, ringProductId, {
      title: "Hijacked Ring",
    });
    expect(crossTenantEdit.success).toBe(false);

    const crossTenantSchema = await getCategoryAttributesAction(goldBangle.id, {
      shopId: shopAId,
      productId: ringProductId,
    });
    expect(crossTenantSchema.success).toBe(false);

    // Non-destructive category switch: Seller A switches Solitaire Ring -> Gold Bangle
    mockSession(sellerASession);
    const ringSizeAttr = await db.attributeDefinition.findUniqueOrThrow({
      where: { code: "ring_size" },
    });

    const switchToBangle = await updateProductAction(shopAId, ringProductId, {
      categoryId: goldBangle.id,
      attributeValues: {
        metal_type: "gold",
        purity: "22K",
        bangle_size: "2-4",
      },
    });
    expect(switchToBangle.success).toBe(true);
    if (!switchToBangle.success) return;

    // ring_size & stone_weight MUST remain persisted in normalized table and surfaced as legacyIncompatibleAttributes
    expect(
      switchToBangle.data.legacyIncompatibleAttributes?.some((l) => l.code === "ring_size")
    ).toBe(true);
    expect(
      switchToBangle.data.legacyIncompatibleAttributes?.some((l) => l.code === "stone_weight")
    ).toBe(true);

    const dbRingSizeRow = await db.productAttributeValue.findUnique({
      where: {
        productId_attributeId: {
          productId: ringProductId,
          attributeId: ringSizeAttr.id,
        },
      },
    });
    expect(dbRingSizeRow).not.toBeNull();
    expect(dbRingSizeRow!.valueText).toBe("14");

    // Switch back to Solitaire Ring -> preserved ring_size & stone_weight reappear without data loss!
    const switchBack = await updateProductAction(shopAId, ringProductId, {
      categoryId: solitaireRing.id,
      attributeValues: {
        purity: "18K",
      },
    });
    expect(switchBack.success).toBe(true);
    if (!switchBack.success) return;
    expect(switchBack.data.typedAttributes?.find((t) => t.code === "ring_size")?.value).toBe("14");
    expect(
      switchBack.data.typedAttributes?.find((t) => t.code === "stone_weight")?.displayValue
    ).toBe("0.75 ct");

    // Opt-in explicit removal on category switch deletes ONLY requested legacy ID
    const optInDiscard = await updateProductAction(shopAId, ringProductId, {
      categoryId: goldBangle.id,
      attributeValues: {
        metal_type: "Gold",
        purity: "22K",
        bangle_size: "2-4",
      },
      removeLegacyAttributeIds: [ringSizeAttr.id],
    });
    expect(optInDiscard.success).toBe(true);
    if (!optInDiscard.success) return;
    expect(
      optInDiscard.data.legacyIncompatibleAttributes?.some((l) => l.code === "ring_size")
    ).toBe(false);
    expect(
      optInDiscard.data.legacyIncompatibleAttributes?.some((l) => l.code === "stone_weight")
    ).toBe(true);

    // Create Kolhapuri Saaj & 925 Silver Jewellery + Custom Product Type (with non-public attr + option deactivation)
    const saajCreate = await createProductAction(shopAId, {
      title: `Maharashtrian Heritage Saaj ${cleanSuffix}`,
      categoryId: kolhapuriSaaj.id,
      grossWeight: 26.5,
      netWeight: 25.0,
      status: "active",
      availabilityStatus: "available",
      attributeValues: {
        metal_type: "Gold",
        purity: "22K",
        finish: "Antique",
        design_style: "Maharashtrian Heritage",
        occasion: ["Bridal", "Festive"],
        craftsmanship_technique: "Handcrafted",
      },
    });
    expect(saajCreate.success).toBe(true);
    if (saajCreate.success) saajProductId = saajCreate.data.id;

    const silverCreate = await createProductAction(shopAId, {
      title: `925 Sterling Oxidised Kada ${cleanSuffix}`,
      categoryId: silverJewellery.id,
      grossWeight: 32.0,
      netWeight: 32.0,
      status: "active",
      availabilityStatus: "available",
      attributeValues: {
        metal_type: "Silver",
        purity: "925 Silver",
        metal_colour: "Oxidised Silver",
      },
    });
    expect(silverCreate.success).toBe(true);
    if (silverCreate.success) silverProductId = silverCreate.data.id;

    // Assign customPt product with screw_lock & non-public internal attr, then deactivate option & category
    const customProdCreate = await createProductAction(shopAId, {
      title: `Artisan Hammered Kada ${cleanSuffix}`,
      categoryId: customPtId,
      status: "active",
      availabilityStatus: "available",
      attributeValues: {
        [`tax_clasp_${cleanSuffix}`]: "retired_latch",
        [`tax_internal_${cleanSuffix}`]: "VAULT-SHELF-42",
      },
    });
    expect(customProdCreate.success).toBe(true);
    if (!customProdCreate.success) return;
    const customProdId = customProdCreate.data.id;

    // Deactivate option 'retired_latch' and category customPtId as Admin
    mockSession(adminSession);
    const optDef = await db.attributeOption.findFirstOrThrow({
      where: { attributeId: customPublicAttrId, value: "retired_latch" },
    });
    const deactOpt = await setAttributeOptionStatusAction(optDef.id, false);
    expect(deactOpt.success).toBe(true);

    const deactCat = await setTaxonomyCategoryStatusAction(customPtId, false, "End-of-season archive");
    expect(deactCat.success).toBe(true);

    // Seller CANNOT assign newly created product to deactivated category or inactive option
    mockSession(sellerASession);
    const assignDeactCat = await createProductAction(shopAId, {
      title: "Blocked Inactive Category Item",
      categoryId: customPtId,
      status: "draft",
      availabilityStatus: "available",
      attributeValues: { [`tax_clasp_${cleanSuffix}`]: "screw_lock" },
    });
    expect(assignDeactCat.success).toBe(false);

    // Existing historical product on customPtId CAN still update unrelated fields while retaining retired_latch
    const editHistorical = await updateProductAction(shopAId, customProdId, {
      description: "Historical product description refreshed safely.",
    });
    expect(editHistorical.success).toBe(true);

    // Clean up custom product reference & non-public draft RLS check
    const draftPrivProd = await createProductAction(shopAId, {
      title: `Private Draft Item ${cleanSuffix}`,
      categoryId: kolhapuriSaaj.id,
      status: "draft",
      availabilityStatus: "available",
      attributeValues: {
        metal_type: "Gold",
        purity: "22K",
        finish: "Antique",
        design_style: "Maharashtrian Heritage",
      },
    });
    expect(draftPrivProd.success).toBe(true);
    if (draftPrivProd.success) {
      // Anon SQL role CAN read public attributes of active product, MUST NOT read draft product attributes OR non-public attr
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE anon;`);
        const anonPublicActiveRows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
          `SELECT id FROM public.product_attribute_values WHERE product_id = '${saajProductId}';`
        );
        expect(anonPublicActiveRows.length).toBeGreaterThan(0);

        const anonDraftRows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
          `SELECT id FROM public.product_attribute_values WHERE product_id = '${draftPrivProd.data.id}';`
        );
        expect(anonDraftRows).toHaveLength(0);

        const anonPrivateRows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
          `SELECT id FROM public.product_attribute_values WHERE product_id = '${customProdId}' AND attribute_id = '${customPrivateAttrId}';`
        );
        expect(anonPrivateRows).toHaveLength(0);
      });
    }

    // Check Seller B reads Shop A via listPublicCatalogueAction -> private attribute hidden on public DTO
    mockSession(null);
    const pubCustom = await getPublicProductByIdAction(customProdId);
    expect(pubCustom.success).toBe(true);
    if (pubCustom.success) {
      expect(
        pubCustom.data.typedAttributes?.some((t) => t.code === `tax_internal_${cleanSuffix}`)
      ).toBe(false);
    }

    // Re-enable customPtId so cleanup can delete safely, and check binding cleanup
    mockSession(adminSession);
    await setTaxonomyCategoryStatusAction(customPtId, true);
    await updateAttributeDefinitionAction(customPublicAttrId, { isActive: false });
    const allBindings = await db.categoryAttribute.findMany({ where: { categoryId: customSubId } });
    for (const b of allBindings) {
      const rem = await removeCategoryAttributeBindingAction(b.id);
      expect(rem.success).toBe(true);
    }
    await db.product.delete({ where: { id: customProdId } });
  });

  it("5. Filters public catalogue hierarchically and protects Gold Rate Pricing Engine & Quotations", async () => {
    mockSession(null);

    // 1. Hierarchical category query: filtering root 'necklaces' returns descendant 'kolhapuri-saaj'
    const neckSearch = await listPublicCatalogueAction({
      categorySlug: "necklaces",
      search: cleanSuffix,
    });
    expect(neckSearch.success).toBe(true);
    if (neckSearch.success) {
      expect(neckSearch.data.products.some((p) => p.id === saajProductId)).toBe(true);
    }

    // 2. Typed attribute filter query: filter by purity="925" returns silverProductId cleanly
    const silverFilter = await listPublicCatalogueAction({
      attributeFilters: { purity: "925" },
      search: cleanSuffix,
    });
    expect(silverFilter.success).toBe(true);
    if (silverFilter.success) {
      expect(silverFilter.data.products.some((p) => p.id === silverProductId)).toBe(true);
      expect(silverFilter.data.products.some((p) => p.id === saajProductId)).toBe(false);
    }

    // 3. Probing private attribute via public filter returns empty array (never leaks non-public values)
    const privateProbe = await listPublicCatalogueAction({
      attributeFilters: { [`tax_internal_${cleanSuffix}`]: "VAULT-SHELF-42" },
    });
    expect(privateProbe.success).toBe(true);
    if (privateProbe.success) {
      expect(privateProbe.data.products).toHaveLength(0);
    }

    // 4. Public shop profile exposes hierarchical taxonomy & public-only typed attributes
    const pubShop = await getPublicShopBySlugAction(shopASlug);
    expect(pubShop.success).toBe(true);
    if (pubShop.success) {
      const saajCard = pubShop.data.products?.find((p) => p.id === saajProductId);
      expect(saajCard?.taxonomy?.displayPath).toBe("Necklaces › Heritage Necklaces › Kolhapuri Saaj");
      expect(
        saajCard?.typedAttributes?.some((a) => a.code === `tax_internal_${cleanSuffix}`)
      ).toBe(false);
    }

    // 5. STRICT ISOLATION TEST: Pricing Engine & Immutable Quotations remain untouched
    // Ensure a valid 916 benchmark rate exists (insert temporary fallback only if missing)
    const existing916 = await db.goldRateRecord.findFirst({
      where: { metalType: "gold", purityCode: "916", validationStatus: "valid" },
    });
    if (!existing916) {
      mockSession(adminSession);
      const rateRes = await enterManualGoldRateAction({
        metalType: "gold",
        purityCode: "916",
        rateType: "SPOT",
        originalValue: "76000",
        originalUnit: "10g",
        effectiveDate: "2026-11-01",
        marketSessionLabel: "Taxonomy Isolation Test Rate",
        isHolidayOrWeekend: false,
        notes: "Temporary fallback rate for taxonomy pricing isolation test",
      });
      expect(rateRes.success).toBe(true);
      if (rateRes.success) createdRateIds.push(rateRes.data.rate.id);
    }

    // Configure pricing profile on saajProductId (916 / gold / 25.000g)
    mockSession(sellerASession);
    const pricingSave = await upsertProductPricingProfileAction(shopAId, saajProductId, {
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      metalFinishNote: "Temple Matte",
      netMetalWeight: "25.000",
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
    expect(pricingSave.success).toBe(true);

    const profileBefore = await db.productPricingProfile.findUniqueOrThrow({
      where: { productId: saajProductId },
    });
    const snapshotBefore = await db.productPriceSnapshot.findFirstOrThrow({
      where: { productId: saajProductId, isCurrent: true },
    });

    // Customer submits enquiry & Seller issues immutable quotation locking 916
    mockSession(customerSession);
    const enqRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: saajProductId,
      enquiryType: "product_enquiry",
      customerName: "Taxonomy Customer",
      customerEmail: customerSession.user.email!,
      message: "Please share formal quote for Kolhapuri Saaj.",
    });
    expect(enqRes.success).toBe(true);
    if (!enqRes.success) return;

    mockSession(sellerASession);
    const quoteRes = await issueQuotationAction(shopAId, {
      enquiryId: enqRes.data.id,
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "25.000",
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
    if (!quoteRes.success) return;
    const lockedQuoteTotal = quoteRes.data.adjustedTotal;

    // Now Seller switches saajProductId category to 'necklaces' and changes descriptive purity attribute to '18K'
    const treeRes = await getTaxonomyTreeAction();
    const necklacesRoot = treeRes.success
      ? treeRes.data.nodes.find((n) => n.slug === "necklaces")!
      : null;
    expect(necklacesRoot).not.toBeNull();

    const attrEdit = await updateProductAction(shopAId, saajProductId, {
      categoryId: necklacesRoot!.id,
      attributeValues: {
        metal_type: "gold",
        purity: "18K",
      },
    });
    expect(attrEdit.success).toBe(true);

    // Pricing profile, current price snapshot, and issued quotation MUST remain untouched!
    const profileAfter = await db.productPricingProfile.findUniqueOrThrow({
      where: { productId: saajProductId },
    });
    const snapshotAfter = await db.productPriceSnapshot.findFirstOrThrow({
      where: { productId: saajProductId, isCurrent: true },
    });
    const quotationAfter = await db.quotation.findUniqueOrThrow({
      where: { id: quoteRes.data.id },
    });

    expect(profileAfter.purityCode).toBe(profileBefore.purityCode);
    expect(profileAfter.purityCode).toBe("916");
    expect(cmpDec(String(snapshotAfter.estimatedTotal), String(snapshotBefore.estimatedTotal))).toBe(0);
    expect(cmpDec(String(quotationAfter.adjustedTotal), lockedQuoteTotal)).toBe(0);
    const quoteInputs = quotationAfter.inputsSnapshotJson as Record<string, unknown>;
    expect(quoteInputs?.purityCode).toBe("916");

    // Read-only seller listing surfaces pricingOverlapHints warning WITHOUT modifying pricing
    const shopProds = await listShopProductsAction(shopAId, { limit: 50 });
    expect(shopProds.success).toBe(true);
    if (shopProds.success) {
      const updatedSaaj = shopProds.data.products.find((p) => p.id === saajProductId);
      const purityHint = updatedSaaj?.pricingOverlapHints?.find(
        (h) => h.pricingOverlapKey === "purity_code"
      );
      expect(purityHint).toBeDefined();
      expect(purityHint?.matches).toBe(false);
      expect(purityHint?.pricingEngineValue).toBe("916");
    }
  });
});
