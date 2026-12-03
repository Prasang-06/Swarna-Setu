import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { Prisma } from "@prisma/client";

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
import { createProductAction, getPublicProductByIdAction } from "@/actions/catalogue";
import { submitEnquiryAction } from "@/actions/enquiries";
import {
  enterManualGoldRateAction,
  getPublicCurrentGoldRatesAction,
  getSellerProductPricingAction,
  syncLiveGoldRatesAction,
  updatePlatformPricingPolicyAction,
  upsertProductPricingProfileAction,
} from "@/actions/pricing";
import {
  acceptCustomerQuotationAction,
  issueQuotationAction,
  listCustomerQuotationsAction,
  listShopQuotationsAction,
  reviseQuotationAction,
} from "@/actions/quotations";
import { PRICING_POLICY_KEY } from "@/lib/pricing/policy";
import { recalculateProductsForRateScope } from "@/lib/pricing/recalculation-service";
import { cmpDec } from "@/lib/pricing/decimal";

const hasLiveDb = Boolean(process.env.DATABASE_URL);
const describeLive = hasLiveDb ? describe : describe.skip;

function mockSession(session: AppSession | null) {
  vi.mocked(getCurrentSession).mockResolvedValue(session);
}

describeLive("Pricing Engine & Immutable Quotations E2E Integration + Security Suite", () => {
  const runSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const ownerUserId = "a7771111-1111-4111-8111-111111111111";
  const staffUserId = "a7772222-2222-4222-8222-222222222222";
  const adminUserId = "a7773333-3333-4333-8333-333333333333";
  const customerUserId = "a7774444-4444-4444-8444-444444444444";
  const otherCustomerId = "a7775555-5555-4555-8555-555555555555";

  let shopAId = "";
  let shopBId = "";
  let staffMembershipId = "";
  let dynamicProductId = "";
  let manualFixedProductId = "";
  let diamondProductId = "";
  let enquiryId = "";
  let quotationV1Id = "";
  let quotationV2Id = "";
  let expiredQuotationId = "";

  const createdRateIds: string[] = [];
  const priorRateStatuses: Array<{ id: string; validationStatus: string }> = [];
  let originalPolicyValue: Prisma.InputJsonValue | null = null;
  let ownerSession!: AppSession;
  let staffSession!: AppSession;
  let adminSession!: AppSession;
  let customerSession!: AppSession;
  let otherCustomerSession!: AppSession;

  beforeAll(async () => {
    // Preserve pre-existing pricing policy and any existing 916 rates for zero test side-effects
    const origPolicy = await db.platformSetting.findUnique({ where: { key: PRICING_POLICY_KEY } });
    originalPolicyValue = (origPolicy?.value as Prisma.InputJsonValue) ?? null;

    const existingRates = await db.goldRateRecord.findMany({
      where: { metalType: "gold", purityCode: "916", validationStatus: { in: ["valid", "stale"] } },
      select: { id: true, validationStatus: true },
    });
    priorRateStatuses.push(...existingRates);

    const users = [
      { id: ownerUserId, email: `pricing.owner.${runSuffix}@example.com`, name: "Pricing Test Owner" },
      { id: staffUserId, email: `pricing.staff.${runSuffix}@example.com`, name: "Pricing Test Staff" },
      { id: adminUserId, email: `pricing.admin.${runSuffix}@example.com`, name: "Pricing Test Admin" },
      { id: customerUserId, email: `pricing.cust.${runSuffix}@example.com`, name: "Pricing Test Customer" },
      { id: otherCustomerId, email: `pricing.other.${runSuffix}@example.com`, name: "Other Customer" },
    ];

    for (const u of users) {
      await db.$executeRawUnsafe(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, created_at, updated_at)
         VALUES ('${u.id}', '${u.email}', '{}', now(), now())
         ON CONFLICT (id) DO NOTHING;`
      );
      await db.profile.upsert({
        where: { id: u.id },
        update: { accountStatus: "active", displayName: u.name, email: u.email },
        create: { id: u.id, displayName: u.name, email: u.email, accountStatus: "active" },
      });
    }

    await db.platformRoleAssignment.upsert({
      where: { userId_roleCode: { userId: adminUserId, roleCode: "super_admin" } },
      update: { revokedAt: null },
      create: { userId: adminUserId, roleCode: "super_admin" },
    });

    const shopA = await db.shop.create({
      data: {
        slug: `pricing-shop-a-${runSuffix}`,
        displayName: "Aurivon Test Gold House",
        sellingStatus: "active",
        verificationStatus: "verified",
        locality: "Dharampeth, Nagpur",
      },
    });
    shopAId = shopA.id;

    const shopB = await db.shop.create({
      data: {
        slug: `pricing-shop-b-${runSuffix}`,
        displayName: "Aurivon Isolated Competitor",
        sellingStatus: "active",
        verificationStatus: "verified",
        locality: "Itwari, Nagpur",
      },
    });
    shopBId = shopB.id;

    const ownerMem = await db.shopMembership.create({
      data: { shopId: shopAId, userId: ownerUserId, role: "owner", status: "active" },
    });

    const staffMem = await db.shopMembership.create({
      data: { shopId: shopAId, userId: staffUserId, role: "staff", status: "active" },
    });
    staffMembershipId = staffMem.id;

    ownerSession = {
      user: { id: ownerUserId, email: users[0].email },
      profile: {
        id: ownerUserId,
        displayName: users[0].name,
        email: users[0].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: ownerMem.id,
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

    staffSession = {
      user: { id: staffUserId, email: users[1].email },
      profile: {
        id: staffUserId,
        displayName: users[1].name,
        email: users[1].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: staffMem.id,
          shopId: shopAId,
          role: "staff",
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

    adminSession = {
      user: { id: adminUserId, email: users[2].email },
      profile: {
        id: adminUserId,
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
      user: { id: customerUserId, email: users[3].email },
      profile: {
        id: customerUserId,
        displayName: users[3].name,
        email: users[3].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };

    otherCustomerSession = {
      user: { id: otherCustomerId, email: users[4].email },
      profile: {
        id: otherCustomerId,
        displayName: users[4].name,
        email: users[4].email,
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
      // Restore pricing policy
      if (originalPolicyValue !== null) {
        await db.platformSetting.upsert({
          where: { key: PRICING_POLICY_KEY },
          update: { value: originalPolicyValue },
          create: { key: PRICING_POLICY_KEY, value: originalPolicyValue, isSecret: false },
        });
      }

      // Remove quotations and test product graphs (preserving audit_logs integrity)
      await db.quotation.deleteMany({ where: { shopId: { in: [shopAId, shopBId].filter(Boolean) } } });
      await db.enquiry.deleteMany({ where: { shopId: { in: [shopAId, shopBId].filter(Boolean) } } });
      if (createdRateIds.length > 0) {
        await db.productPriceSnapshot.deleteMany({ where: { rateRecordId: { in: createdRateIds } } });
      }
      await db.productPriceSnapshot.deleteMany({
        where: { shopId: { in: [shopAId, shopBId].filter(Boolean) } },
      });
      await db.productPricingProfile.deleteMany({
        where: { shopId: { in: [shopAId, shopBId].filter(Boolean) } },
      });
      await db.product.deleteMany({ where: { shopId: { in: [shopAId, shopBId].filter(Boolean) } } });

      if (createdRateIds.length > 0) {
        await db.goldRateRecord.deleteMany({ where: { id: { in: createdRateIds } } });
      }
      for (const prev of priorRateStatuses) {
        await db.goldRateRecord.update({
          where: { id: prev.id },
          data: { validationStatus: prev.validationStatus },
        });
      }
      await recalculateProductsForRateScope(db, { metalType: "gold", purityCode: "916" });

      await db.shopMembershipPermission.deleteMany({
        where: { membershipId: staffMembershipId || undefined },
      });
      await db.shopMembership.deleteMany({ where: { shopId: { in: [shopAId, shopBId].filter(Boolean) } } });
      await db.shop.updateMany({
        where: { id: { in: [shopAId, shopBId].filter(Boolean) } },
        data: { sellingStatus: "suspended", verificationStatus: "rejected" },
      });
      await db.platformRoleAssignment.deleteMany({ where: { userId: adminUserId } });
      await db.profile.updateMany({
        where: { id: { in: [ownerUserId, staffUserId, adminUserId, customerUserId, otherCustomerId] } },
        data: { accountStatus: "suspended" },
      });
    } catch {
      // Non-fatal cleanup
    }
  });

  it("1. Direct PostgreSQL PostgREST boundary blocks client writes and masks private snapshot columns", async () => {
    await db.$executeRawUnsafe("SET ROLE authenticated;");
    try {
      await expect(
        db.$executeRawUnsafe(
          `INSERT INTO public.gold_rate_records (purity_code, provider_code, source_type, original_value, original_unit, rate_per_gram, effective_date)
           VALUES ('916', 'rogue', 'manual_admin', 75000, '10g', 7500, '2026-11-09');`
        )
      ).rejects.toThrow(/permission denied/i);

      await expect(
        db.$executeRawUnsafe(`UPDATE public.product_pricing_profiles SET manual_selling_price = 1;`)
      ).rejects.toThrow(/permission denied/i);

      await expect(
        db.$executeRawUnsafe(`UPDATE public.quotations SET adjusted_total = 1;`)
      ).rejects.toThrow(/permission denied/i);
    } finally {
      await db.$executeRawUnsafe("RESET ROLE;");
    }

    await db.$executeRawUnsafe("SET ROLE anon;");
    try {
      await expect(db.$executeRawUnsafe("SELECT * FROM public.product_pricing_profiles;")).rejects.toThrow(
        /permission denied/i
      );
      await expect(db.$executeRawUnsafe("SELECT * FROM public.product_price_snapshots;")).rejects.toThrow(
        /permission denied/i
      );
      await expect(db.$executeRawUnsafe("SELECT * FROM public.quotations;")).rejects.toThrow(
        /permission denied/i
      );

      // Safe public view excludes calculated_dynamic_total column altogether
      const viewCols = await db.$queryRawUnsafe<Array<{ column_name: string }>>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'public_product_price_snapshots';`
      );
      const colNames = viewCols.map((c) => c.column_name);
      expect(colNames).toContain("estimated_total");
      expect(colNames).not.toContain("calculated_dynamic_total");
      expect(colNames).not.toContain("manual_override_reason");
    } finally {
      await db.$executeRawUnsafe("RESET ROLE;");
    }
  });

  it("2. Enforces fail-closed staff permissions and cross-tenant boundaries for pricing & quotations", async () => {
    // Owner creates 3 products in Shop A
    mockSession(ownerSession);
    const p1 = await createProductAction(shopAId, {
      title: `22K Dynamic Bangle ${runSuffix}`,
      description: "Bullion linked gold bangle",
      grossWeight: 12.5,
      netWeight: 10.0,
      status: "active",
    });
    expect(p1.success).toBe(true);
    if (!p1.success) return;
    dynamicProductId = p1.data.id;

    const p2 = await createProductAction(shopAId, {
      title: `22K Fixed Heritage Cuff ${runSuffix}`,
      description: "Manual showroom fixed piece",
      grossWeight: 11.2,
      netWeight: 10.0,
      status: "active",
    });
    expect(p2.success).toBe(true);
    if (!p2.success) return;
    manualFixedProductId = p2.data.id;

    const p3 = await createProductAction(shopAId, {
      title: `Certified Loose Solitaire Parcel ${runSuffix}`,
      description: "Non-gold diamond piece",
      grossWeight: 2.0,
      status: "active",
    });
    expect(p3.success).toBe(true);
    if (!p3.success) return;
    diamondProductId = p3.data.id;

    // Staff without explicit `pricing.manage` grant is denied
    mockSession(staffSession);
    const deniedStaffPricing = await upsertProductPricingProfileAction(shopAId, dynamicProductId, {
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "10.000",
      makingChargeType: "percentage",
      makingChargeValue: "10",
    });
    expect(deniedStaffPricing.success).toBe(false);
    if (!deniedStaffPricing.success) {
      expect(deniedStaffPricing.error.code).toBe("FORBIDDEN");
    }

    // Grant `pricing.manage` explicitly in DB -> staff succeeds
    const pricingPerm = await db.shopPermission.findUnique({ where: { code: "pricing.manage" } });
    expect(pricingPerm).toBeTruthy();
    await db.shopMembershipPermission.create({
      data: {
        membershipId: staffMembershipId,
        permissionId: pricingPerm!.id,
      },
    });

    const allowedStaffPricing = await upsertProductPricingProfileAction(shopAId, dynamicProductId, {
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "22K",
      metalFinishNote: "Yellow Gold Matte Finish",
      netMetalWeight: "10.000",
      makingChargeType: "percentage",
      makingChargeValue: "10",
      wastageType: "percentage",
      wastageValue: "2",
      stoneValue: "5000",
      otherCharges: "0",
    });
    expect(allowedStaffPricing.success).toBe(true);

    // Cross-tenant attempt into Shop B fails closed
    const crossTenantRes = await upsertProductPricingProfileAction(shopBId, dynamicProductId, {
      pricingMode: "quote_only",
      metalType: "gold",
    });
    expect(crossTenantRes.success).toBe(false);
    if (!crossTenantRes.success) {
      expect(crossTenantRes.error.code).toBe("CROSS_TENANT_VIOLATION");
    }

    // Configure manual_fixed & non-gold products as owner
    mockSession(ownerSession);
    const fixedSetup = await upsertProductPricingProfileAction(shopAId, manualFixedProductId, {
      pricingMode: "manual_fixed",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "10.000",
      makingChargeType: "percentage",
      makingChargeValue: "10",
      manualSellingPrice: "92500",
      manualOverrideReason: "Showroom festival fixed pricing offer",
    });
    expect(fixedSetup.success).toBe(true);

    const diamondSetup = await upsertProductPricingProfileAction(shopAId, diamondProductId, {
      pricingMode: "manual_fixed",
      metalType: "diamond",
      makingChargeType: "flat",
      makingChargeValue: "0",
      manualSellingPrice: "120000",
      manualOverrideReason: "GIA certified diamond parcel fixed quote",
    });
    expect(diamondSetup.success).toBe(true);
  });

  it("3. Enforces admin governance on rate entry, keeps provider disabled fail-closed, and updates dynamic prices without leaking private fixed baselines", async () => {
    // Non-admin seller cannot enter gold rates or change platform policy
    mockSession(ownerSession);
    const forbiddenRate = await enterManualGoldRateAction({
      metalType: "gold",
      purityCode: "916",
      rateType: "SPOT",
      originalValue: "75000",
      originalUnit: "10g",
      effectiveDate: "2026-11-09",
      notes: "Unauthorized seller attempt",
    });
    expect(forbiddenRate.success).toBe(false);
    if (!forbiddenRate.success) {
      expect(forbiddenRate.error.code).toBe("FORBIDDEN");
    }

    // Super Admin tests licensed sync while unactivated -> fails closed cleanly
    mockSession(adminSession);
    const syncRes = await syncLiveGoldRatesAction();
    expect(syncRes.success).toBe(true);
    if (syncRes.success) {
      expect(syncRes.data.ok).toBe(false);
      expect(syncRes.data.reasonCode).toBe("LICENSE_UNCONFIRMED");
      expect(syncRes.data.syncedCount).toBe(0);
    }

    // Super Admin enters manual fallback rate: ₹75,000 per 10g -> ₹7,500.0000/g
    const rateRes = await enterManualGoldRateAction({
      metalType: "gold",
      purityCode: "916",
      rateType: "SPOT",
      originalValue: "75000",
      originalUnit: "10g",
      effectiveDate: "2026-11-09",
      sourceReference: "Nagpur Sarafa Reference Desk (Manual Fallback)",
      notes: "Test manual fallback rate for 22K 916 gold",
    });
    expect(rateRes.success).toBe(true);
    if (!rateRes.success) return;

    createdRateIds.push(rateRes.data.rate.id);
    expect(cmpDec(rateRes.data.rate.ratePerGram, "7500")).toBe(0);
    expect(rateRes.data.rate.isManualFallback).toBe(true);
    expect(rateRes.data.recalculatedCount).toBeGreaterThanOrEqual(2);

    // Public dynamic product reflects ₹7,500/g:
    // Metal = 10 * 7500 = 75,000; Making 10% = 7,500; Wastage 2% = 1,500; Stone = 5,000
    // Pre-tax = 89,000; 3% GST = 2,670; Estimated Total = 91,670.00
    mockSession(null);
    const pubDyn = await getPublicProductByIdAction(dynamicProductId);
    expect(pubDyn.success).toBe(true);
    if (pubDyn.success) {
      expect(pubDyn.data.pricingSummary).toBeTruthy();
      if (pubDyn.data.pricingSummary) {
        expect(cmpDec(pubDyn.data.pricingSummary.estimatedTotal!, "91670")).toBe(0);
        expect(pubDyn.data.pricingSummary.isManualRateSource).toBe(true);
        expect(pubDyn.data.pricingSummary.priceSourceBadge).toContain("Admin Fallback Rate");
        expect(pubDyn.data.pricingSummary.priceSourceBadge).not.toMatch(/Live/i);
        expect(pubDyn.data.pricingSummary.metalFinishNote).toBe("Yellow Gold Matte Finish");
      }
    }

    // Public manual_fixed product keeps ₹92,500 and NEVER leaks calculatedDynamicTotal or breakdown
    const pubFixed = await getPublicProductByIdAction(manualFixedProductId);
    expect(pubFixed.success).toBe(true);
    if (pubFixed.success) {
      expect(pubFixed.data.pricingSummary).toBeTruthy();
      if (pubFixed.data.pricingSummary) {
        expect(cmpDec(pubFixed.data.pricingSummary.estimatedTotal!, "92500")).toBe(0);
        expect(pubFixed.data.pricingSummary.isManualPrice).toBe(true);
        expect(pubFixed.data.pricingSummary.priceSourceBadge).toBe("Seller Fixed Price");
        expect(pubFixed.data.pricingSummary.applicableRatePerGram).toBeNull();
        expect(pubFixed.data.pricingSummary.metalValue).toBeNull();
        expect("calculatedDynamicTotal" in pubFixed.data.pricingSummary).toBe(false);
      }
    }

    // Verify PostgreSQL public view ALSO masks metal_value / tax_amount on manual_fixed item
    await db.$executeRawUnsafe("SET ROLE anon;");
    try {
      const viewRows = await db.$queryRawUnsafe<
        Array<{ metal_value: string | null; applicable_rate_per_gram: string | null; estimated_total: string }>
      >(
        `SELECT metal_value::text, applicable_rate_per_gram::text, estimated_total::text
         FROM public.public_product_price_snapshots WHERE product_id = '${manualFixedProductId}';`
      );
      expect(viewRows).toHaveLength(1);
      expect(viewRows[0].estimated_total).toBe("92500.00");
      expect(viewRows[0].metal_value).toBeNull();
      expect(viewRows[0].applicable_rate_per_gram).toBeNull();
    } finally {
      await db.$executeRawUnsafe("RESET ROLE;");
    }

    // Seller private view DOES see internal calculatedDynamicTotal (10*7500 + 10% = 82500 + 3% GST = 84975.00)
    mockSession(ownerSession);
    const sellerFixed = await getSellerProductPricingAction(shopAId, manualFixedProductId);
    expect(sellerFixed.success).toBe(true);
    if (sellerFixed.success && sellerFixed.data.profile) {
      expect(cmpDec(sellerFixed.data.profile.manualSellingPrice!, "92500")).toBe(0);
      expect(cmpDec(sellerFixed.data.profile.calculatedDynamicTotal!, "84975")).toBe(0);
    }

    // Public rates board confirms manual fallback metadata
    mockSession(null);
    const boardRes = await getPublicCurrentGoldRatesAction();
    expect(boardRes.success).toBe(true);
    if (boardRes.success) {
      expect(boardRes.data.rates.some((r) => r.id === rateRes.data.rate.id)).toBe(true);
    }
  });

  it("4. Locks issued quotations against later rate spikes, enforces DB immutability trigger, and supports versioned revisions & customer acceptance", async () => {
    // Customer creates an enquiry
    mockSession(customerSession);
    const enqRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: dynamicProductId,
      customerName: "Pricing Test Customer",
      customerEmail: `pricing.cust.${runSuffix}@example.com`,
      customerPhone: "+919822334455",
      enquiryType: "product_enquiry",
      message: "Please lock an official quotation for this 22K bangle.",
    });
    expect(enqRes.success).toBe(true);
    if (!enqRes.success) return;
    enquiryId = enqRes.data.id;

    // Owner issues Quotation v1 at current ₹7,500/g rate -> ₹91,670.00
    mockSession(ownerSession);
    const q1Res = await issueQuotationAction(shopAId, {
      enquiryId,
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "10.000",
      makingChargeType: "percentage",
      makingChargeValue: "10",
      wastageType: "percentage",
      wastageValue: "2",
      stoneValue: "5000",
      otherCharges: "0",
      validityHours: 24,
      sellerNotes: "Locked at benchmark manual fallback ₹7,500/g.",
    });
    expect(q1Res.success).toBe(true);
    if (!q1Res.success) return;

    quotationV1Id = q1Res.data.id;
    expect(q1Res.data.versionNumber).toBe(1);
    expect(q1Res.data.status).toBe("issued");
    expect(cmpDec(q1Res.data.calculatedTotal, "91670")).toBe(0);
    expect(cmpDec(q1Res.data.adjustedTotal, "91670")).toBe(0);
    expect(cmpDec(String(q1Res.data.rateSnapshot.baseRatePerGram), "7500")).toBe(0);

    // Admin subsequently bumps 916 gold rate to ₹80,000/10g (₹8,000/g)
    mockSession(adminSession);
    const higherRateRes = await enterManualGoldRateAction({
      metalType: "gold",
      purityCode: "916",
      rateType: "PM",
      originalValue: "80000",
      originalUnit: "10g",
      effectiveDate: "2026-11-09",
      notes: "Evening rate hike test — must NOT mutate issued quotation v1",
    });
    expect(higherRateRes.success).toBe(true);
    if (!higherRateRes.success) return;
    createdRateIds.push(higherRateRes.data.rate.id);

    // Public dynamic product price increases, BUT issued Quotation v1 stays LOCKED at ₹91,670.00!
    const pubDynAfterHike = await getPublicProductByIdAction(dynamicProductId);
    expect(pubDynAfterHike.success).toBe(true);
    if (pubDynAfterHike.success && pubDynAfterHike.data.pricingSummary) {
      expect(cmpDec(pubDynAfterHike.data.pricingSummary.estimatedTotal!, "91670")).not.toBe(0);
    }

    mockSession(customerSession);
    const custQuotesBeforeRev = await listCustomerQuotationsAction(enquiryId);
    expect(custQuotesBeforeRev.success).toBe(true);
    if (custQuotesBeforeRev.success) {
      const v1 = custQuotesBeforeRev.data.find((q) => q.id === quotationV1Id);
      expect(v1).toBeTruthy();
      expect(cmpDec(v1!.adjustedTotal, "91670")).toBe(0);
      expect(cmpDec(String(v1!.rateSnapshot.baseRatePerGram), "7500")).toBe(0);
    }

    // PostgreSQL BEFORE UPDATE trigger blocks modifying locked quotation amounts directly!
    await expect(
      db.$executeRawUnsafe(
        `UPDATE public.quotations SET adjusted_total = 12345.00 WHERE id = '${quotationV1Id}';`
      )
    ).rejects.toThrow(/Issued quotations are immutable/i);

    // Revision without adjustment reason fails policy validation
    mockSession(ownerSession);
    const missingReasonRev = await reviseQuotationAction(shopAId, quotationV1Id, {
      enquiryId,
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "10.000",
      makingChargeType: "percentage",
      makingChargeValue: "10",
      wastageType: "percentage",
      wastageValue: "2",
      stoneValue: "5000",
      otherCharges: "0",
      manualAdjustedTotal: "90000",
    });
    expect(missingReasonRev.success).toBe(false);
    if (!missingReasonRev.success) {
      expect(missingReasonRev.error.code).toBe("VALIDATION_FAILED");
    }

    // Valid revision creates v2 and marks v1 superseded
    const q2Res = await reviseQuotationAction(shopAId, quotationV1Id, {
      enquiryId,
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "10.000",
      makingChargeType: "percentage",
      makingChargeValue: "10",
      wastageType: "percentage",
      wastageValue: "2",
      stoneValue: "5000",
      otherCharges: "0",
      manualAdjustedTotal: "94500",
      adjustmentReason: "Showroom festive goodwill cap after evening gold hike",
    });
    expect(q2Res.success).toBe(true);
    if (!q2Res.success) return;

    quotationV2Id = q2Res.data.id;
    expect(q2Res.data.versionNumber).toBe(2);
    expect(q2Res.data.quotationNumber).toBe(q1Res.data.quotationNumber);
    expect(q2Res.data.isManualAdjustment).toBe(true);
    expect(cmpDec(q2Res.data.adjustedTotal, "94500")).toBe(0);

    const shopQuotesAfterRev = await listShopQuotationsAction(shopAId, enquiryId);
    expect(shopQuotesAfterRev.success).toBe(true);
    if (shopQuotesAfterRev.success) {
      const v1Updated = shopQuotesAfterRev.data.find((q) => q.id === quotationV1Id);
      expect(v1Updated?.status).toBe("superseded");
      expect(v1Updated?.supersededById).toBe(quotationV2Id);
    }

    // Unrelated customer cannot accept Customer A's quotation
    mockSession(otherCustomerSession);
    const hijackAccept = await acceptCustomerQuotationAction(quotationV2Id);
    expect(hijackAccept.success).toBe(false);
    if (!hijackAccept.success) {
      expect(hijackAccept.error.code).toBe("FORBIDDEN");
    }

    // Cannot accept superseded v1
    mockSession(customerSession);
    const acceptSuperseded = await acceptCustomerQuotationAction(quotationV1Id);
    expect(acceptSuperseded.success).toBe(false);

    // Valid customer acceptance of v2 succeeds
    const acceptV2 = await acceptCustomerQuotationAction(quotationV2Id);
    expect(acceptV2.success).toBe(true);
    if (acceptV2.success) {
      expect(acceptV2.data.status).toBe("accepted");
    }

    // Expired quotation cannot be accepted
    const expiredRow = await db.quotation.create({
      data: {
        quotationGroupId: q2Res.data.quotationGroupId,
        quotationNumber: `${q2Res.data.quotationNumber}-EXP`,
        versionNumber: 3,
        enquiryId,
        shopId: shopAId,
        productId: dynamicProductId,
        customerId: customerUserId,
        status: "issued",
        pricingMode: "custom_quote",
        adjustedTotal: new Prisma.Decimal("50000.00"),
        validityHours: new Prisma.Decimal("1.00"),
        issuedAt: new Date(Date.now() - 7200_000),
        validUntil: new Date(Date.now() - 3600_000),
        createdBy: ownerUserId,
      },
    });
    expiredQuotationId = expiredRow.id;

    const acceptExpired = await acceptCustomerQuotationAction(expiredQuotationId);
    expect(acceptExpired.success).toBe(false);
    if (!acceptExpired.success) {
      expect(acceptExpired.error.message).toMatch(/expired/i);
    }

    const auditActions = await db.auditLog.findMany({
      where: {
        action: {
          in: [
            "gold_rate.manual_fallback.create",
            "product.pricing_profile.upsert",
            "quotation.issue",
            "quotation.revise",
            "quotation.accept",
          ],
        },
        createdAt: { gte: new Date(Date.now() - 120_000) },
      },
      select: { action: true },
    });
    const seen = new Set(auditActions.map((a) => a.action));
    expect(seen.has("gold_rate.manual_fallback.create")).toBe(true);
    expect(seen.has("product.pricing_profile.upsert")).toBe(true);
    expect(seen.has("quotation.issue")).toBe(true);
    expect(seen.has("quotation.revise")).toBe(true);
    expect(seen.has("quotation.accept")).toBe(true);
  });

  it("5. Respects dynamically updated platform policy limits & Nagpur city adjustment toggle", async () => {
    mockSession(adminSession);
    const polUpdate = await updatePlatformPricingPolicyAction(
      {
        wastagePolicy: {
          enabled: true,
          allowedTypes: ["none", "percentage"],
          defaultType: "none",
          maxPercentLimit: 5,
        },
        manualOverridePolicy: {
          allowSellerManualPrice: true,
          requireOverrideReason: true,
          maxDeltaFromCalculatedPercent: 10,
        },
        cityAdjustment: {
          enabled: true,
          cityName: "Nagpur",
          defaultAdjustmentPerGramInr: "50.00",
          policyStatus: "test_enabled",
        },
      },
      "Automated test policy cap verification"
    );
    expect(polUpdate.success).toBe(true);

    // Wastage > 5% cap must now fail closed
    mockSession(ownerSession);
    const overWastage = await upsertProductPricingProfileAction(shopAId, dynamicProductId, {
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "10.000",
      makingChargeType: "percentage",
      makingChargeValue: "10",
      wastageType: "percentage",
      wastageValue: "8",
    });
    expect(overWastage.success).toBe(false);
    if (!overWastage.success) {
      expect(overWastage.error.message).toMatch(/5%/);
    }

    // Dynamic calculation now includes +₹50/g Nagpur adjustment on top of ₹8,000/g = ₹8,050/g
    const pubAfterCityAdj = await getPublicProductByIdAction(dynamicProductId);
    expect(pubAfterCityAdj.success).toBe(true);
    if (pubAfterCityAdj.success && pubAfterCityAdj.data.pricingSummary) {
      expect(cmpDec(pubAfterCityAdj.data.pricingSummary.applicableRatePerGram!, "8050")).toBe(0);
    }
  });
});
