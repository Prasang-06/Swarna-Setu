import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import {
  createProductAction,
  getPublicProductByIdAction,
  updateProductAction,
  type SerializedProduct,
} from "@/actions/catalogue";
import { searchPublicCatalogueAction } from "@/actions/discovery";
import { upsertProductPricingProfileAction } from "@/actions/pricing";
import {
  checkDeliveryServiceabilityAction,
  createCustomerAddressAction,
  updateShopDeliverySettingsAction,
} from "@/actions/fulfilment";
import {
  checkoutMultiVendorAction,
  checkoutProductAction,
  completeOrderCollectionAction,
  convertQuotationToOrderAction,
  getCheckoutCartProductsAction,
  updateSellerOrderStatusAction,
} from "@/actions/orders";
import { resolveProductPurchasePolicy } from "@/lib/catalogue/purchasing";
import type { PublicPriceSummaryDTO } from "@/lib/pricing/types";

const hasLiveDb = Boolean(process.env.DATABASE_URL);
const describeLive = hasLiveDb ? describe : describe.skip;

function makePriceSummary(
  overrides: Partial<PublicPriceSummaryDTO> = {}
): PublicPriceSummaryDTO {
  const now = new Date().toISOString();
  return {
    pricingMode: "manual_fixed",
    isManualPrice: true,
    isStaleRate: false,
    isManualRateSource: false,
    isHolidayOrWeekendRate: false,
    isRateUnavailable: false,
    rateUnavailableReason: null,
    currency: "INR",
    metalType: "fashion",
    purityCode: null,
    purityDisplayLabel: "Fashion / Imitation",
    metalFinishNote: null,
    netMetalWeight: null,
    applicableRatePerGram: null,
    rateEffectiveDate: null,
    rateFetchedAt: null,
    rateType: null,
    rateProviderCode: null,
    metalValue: null,
    makingCharges: null,
    makingChargeRuleLabel: null,
    wastageCharges: null,
    wastageRuleLabel: null,
    stoneValue: null,
    otherCharges: null,
    otherChargesLabel: null,
    preTaxTotal: "2450.00",
    taxRatePercent: "0.00",
    taxLabel: "GST Included",
    taxDisplayMode: "inclusive",
    taxAmount: "0.00",
    estimatedTotal: "2450.00",
    displayPriceLabel: "₹2,450",
    priceSourceBadge: "Fixed catalogue price",
    calculatedAt: now,
    lineItems: [],
    ...overrides,
  };
}

function buildMockProduct(overrides: Partial<SerializedProduct> = {}): SerializedProduct {
  const now = new Date().toISOString();
  const basePricing = makePriceSummary();

  return {
    id: "00000000-0000-4000-8000-000000000001",
    shopId: "00000000-0000-4000-8000-000000000010",
    categoryId: null,
    title: "Kundan Polki Artificial Choker Set",
    slug: "kundan-polki-artificial-choker-set",
    description: "Handcrafted gold-plated brass artificial choker with matching earrings.",
    sku: "ART-CHK-001",
    grossWeight: 42,
    netWeight: 38,
    status: "active",
    availabilityStatus: "available",
    stockMode: "standard",
    trackInventory: true,
    fulfilmentOptions: "both",
    deliveryLeadDays: 3,
    purchaseMode: null,
    inStock: true,
    hasInventoryRecord: true,
    attributes: { metal_type: "Brass / Gold-Plated Artificial" },
    pricing: {},
    metadata: {},
    pricingSummary: basePricing,
    createdAt: now,
    updatedAt: now,
    category: {
      id: "00000000-0000-4000-8000-000000000020",
      name: "Fashion & Artificial Necklaces",
      slug: "fashion-necklaces",
    },
    shop: {
      id: "00000000-0000-4000-8000-000000000010",
      slug: "royal-art-jewellers",
      displayName: "Royal Art Jewellers",
      verificationStatus: "verified",
      deliveryEnabled: true,
    },
    ...overrides,
  };
}

// ============================================================================
// 1. UNIT TESTS — Purchase Policy, Material Defaults & Edge Cases (No DB req)
// ============================================================================
describe("Direct Buy purchasing policy resolution (unit)", () => {
  it("1. enables direct buy for ready-to-buy artificial/fashion jewellery with valid price & stock", () => {
    const product = buildMockProduct();
    const policy = resolveProductPurchasePolicy(product);

    expect(policy.isGoldMaterial).toBe(false);
    expect(policy.canDirectBuy).toBe(true);
    expect(policy.primaryAction).toBe("direct_buy");
    expect(policy.unitPrice).toBe(2450);
    expect(policy.supportsDelivery).toBe(true);
    expect(policy.supportsCollection).toBe(true);
    expect(policy.directBuyDisabledReason).toBeNull();
  });

  it("2. enables direct buy for eligible ready-to-buy 925 sterling silver non-gold jewellery", () => {
    const product = buildMockProduct({
      title: "925 Sterling Silver Anklet",
      attributes: { metal_type: "925 Sterling Silver", purity: "925" },
      pricingSummary: {
        ...buildMockProduct().pricingSummary!,
        metalType: "silver",
        purityCode: "925",
        estimatedTotal: "3800.00",
      },
    });
    const policy = resolveProductPurchasePolicy(product);

    expect(policy.isGoldMaterial).toBe(false);
    expect(policy.canDirectBuy).toBe(true);
    expect(policy.primaryAction).toBe("direct_buy");
    expect(policy.unitPrice).toBe(3800);
  });

  it("3. retains quotation workflow by default for gold jewellery", () => {
    const product = buildMockProduct({
      title: "22K Heritage Gold Temple Necklace",
      attributes: { metal_type: "22K Yellow Gold", purity: "22K" },
      pricingSummary: makePriceSummary({
        pricingMode: "dynamic_metal",
        metalType: "gold",
        purityCode: "22K",
        purityDisplayLabel: "22K Gold (916)",
        estimatedTotal: "185000.00",
        displayPriceLabel: "Est. ₹1,85,000",
        isManualPrice: false,
        isRateUnavailable: false,
      }),
    });
    const policy = resolveProductPurchasePolicy(product);

    expect(policy.isGoldMaterial).toBe(true);
    expect(policy.canDirectBuy).toBe(false);
    expect(policy.canRequestQuotation).toBe(true);
    expect(policy.primaryAction).toBe("quote_only");
  });

  it("4. forces custom/made-to-order non-gold items into Request Quotation workflow", () => {
    const product = buildMockProduct({
      availabilityStatus: "made_to_order",
      stockMode: "made_to_order",
      purchaseMode: "direct_buy", // even if toggled, custom items stay quote-only
    });
    const policy = resolveProductPurchasePolicy(product);

    expect(policy.isCustomOrMadeToOrder).toBe(true);
    expect(policy.canDirectBuy).toBe(false);
    expect(policy.canRequestQuotation).toBe(true);
    expect(policy.primaryAction).toBe("quote_only");
  });

  it("5. blocks direct buy for out-of-stock, zero-inventory, or reserved items", () => {
    const explicitOos = resolveProductPurchasePolicy(
      buildMockProduct({ availabilityStatus: "out_of_stock", purchaseMode: "direct_buy" })
    );
    expect(explicitOos.canDirectBuy).toBe(false);
    expect(explicitOos.isOutOfStock).toBe(true);
    expect(explicitOos.primaryAction).toBe("unavailable");

    const trackedOos = resolveProductPurchasePolicy(
      buildMockProduct({ inStock: false, hasInventoryRecord: true })
    );
    expect(trackedOos.canDirectBuy).toBe(false);
    expect(trackedOos.isOutOfStock).toBe(true);

    const missingInventory = resolveProductPurchasePolicy(
      buildMockProduct({ trackInventory: true, hasInventoryRecord: false })
    );
    expect(missingInventory.canDirectBuy).toBe(false);
    expect(missingInventory.isOutOfStock).toBe(true);

    const reserved = resolveProductPurchasePolicy(
      buildMockProduct({ availabilityStatus: "reserved" })
    );
    expect(reserved.canDirectBuy).toBe(false);
    expect(reserved.isUnavailableStatus).toBe(true);
    expect(reserved.canRequestQuotation).toBe(true);
  });

  it("6. blocks direct buy for unpriced or quote_only pricing profiles", () => {
    const unpriced = resolveProductPurchasePolicy(buildMockProduct({ pricingSummary: null }));
    expect(unpriced.canDirectBuy).toBe(false);
    expect(unpriced.canRequestQuotation).toBe(true);
    expect(unpriced.hasConfirmedPrice).toBe(false);

    const quoteProfile = resolveProductPurchasePolicy(
      buildMockProduct({
        pricingSummary: {
          ...buildMockProduct().pricingSummary!,
          pricingMode: "quote_only",
          estimatedTotal: null,
        },
      })
    );
    expect(quoteProfile.canDirectBuy).toBe(false);
    expect(quoteProfile.canRequestQuotation).toBe(true);
  });

  it("7. enforces delivery eligibility strictly against product & showroom configuration", () => {
    const collectOnly = resolveProductPurchasePolicy(
      buildMockProduct({ fulfilmentOptions: "collect_only" })
    );
    expect(collectOnly.canDirectBuy).toBe(true);
    expect(collectOnly.supportsCollection).toBe(true);
    expect(collectOnly.supportsDelivery).toBe(false);

    const shopDisabledBoth = resolveProductPurchasePolicy(
      buildMockProduct({
        fulfilmentOptions: "both",
        shop: { ...buildMockProduct().shop!, deliveryEnabled: false },
      })
    );
    expect(shopDisabledBoth.canDirectBuy).toBe(true);
    expect(shopDisabledBoth.supportsCollection).toBe(true);
    expect(shopDisabledBoth.supportsDelivery).toBe(false);

    const shopDisabledDeliverOnly = resolveProductPurchasePolicy(
      buildMockProduct({
        fulfilmentOptions: "deliver_only",
        shop: { ...buildMockProduct().shop!, deliveryEnabled: false },
      })
    );
    expect(shopDisabledDeliverOnly.canDirectBuy).toBe(false);
    expect(shopDisabledDeliverOnly.supportsCollection).toBe(false);
    expect(shopDisabledDeliverOnly.supportsDelivery).toBe(false);
  });

  it("8. respects seller explicit purchaseMode configuration overriding material defaults", () => {
    const goldWithBoth = resolveProductPurchasePolicy(
      buildMockProduct({
        title: "22K Gold Coin 2g",
        purchaseMode: "both",
        attributes: { metal_type: "gold", purity: "22K" },
        pricingSummary: {
          ...buildMockProduct().pricingSummary!,
          metalType: "gold",
          purityCode: "22K",
          estimatedTotal: "17500.00",
        },
      })
    );
    expect(goldWithBoth.isGoldMaterial).toBe(true);
    expect(goldWithBoth.canDirectBuy).toBe(true);
    expect(goldWithBoth.canRequestQuotation).toBe(true);
    expect(goldWithBoth.effectivePurchaseMode).toBe("both");

    const artificialQuoteOnly = resolveProductPurchasePolicy(
      buildMockProduct({ purchaseMode: "quote_only" })
    );
    expect(artificialQuoteOnly.isGoldMaterial).toBe(false);
    expect(artificialQuoteOnly.canDirectBuy).toBe(false);
    expect(artificialQuoteOnly.canRequestQuotation).toBe(true);
  });
});

// ============================================================================
// 2. LIVE DATABASE E2E TESTS — All 10 Required Direct Buy & Quotation Scenarios
// ============================================================================
describeLive("Direct Buy & Quotation End-to-End (live DB)", () => {
  const runTag = randomUUID().slice(0, 8);
  const sellerAId = randomUUID();
  const sellerBId = randomUUID();
  const customerId = randomUUID();
  const shopAId = randomUUID();
  const shopBId = randomUUID();
  const branchAId = randomUUID();
  const branchBId = randomUUID();

  let customerAddressId = "";
  let artificialProductId = "";
  let silverProductId = "";
  let goldQuoteProductId = "";
  let customProductId = "";
  let oosProductId = "";
  let unpricedProductId = "";
  let collectOnlyProductId = "";
  let shopBArtificialProductId = "";
  let quotationId = "";

  const createdOrderIds: string[] = [];
  const createdProductIds: string[] = [];

  async function mockSessionFor(userId: string): Promise<AppSession> {
    const profile = await db.profile.findUnique({ where: { id: userId } });
    if (!profile) throw new Error(`Missing profile ${userId}`);
    const memberships = await db.shopMembership.findMany({
      where: { userId, status: "active" },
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
    });
    const platformRoles = await db.platformRoleAssignment.findMany({
      where: { userId, revokedAt: null },
    });

    const session: AppSession = {
      user: {
        id: profile.id,
        email: profile.email ?? undefined,
        phone: profile.phone ?? undefined,
      },
      profile: {
        id: profile.id,
        displayName: profile.displayName,
        email: profile.email,
        phone: profile.phone,
        accountStatus: profile.accountStatus,
        avatarPath: profile.avatarPath,
      },
      shopMemberships: memberships.map((m) => ({
        id: m.id,
        shopId: m.shopId,
        role: m.role,
        status: m.status,
        shop: m.shop,
      })),
      platformRoles: platformRoles.map((r) => r.roleCode),
    };
    vi.mocked(getCurrentSession).mockResolvedValue(session);
    return session;
  }

  beforeAll(async () => {
    // 1. Seed isolated customer & two showroom sellers in auth.users -> public.profiles
    const seededUsers = [
      { id: sellerAId, email: `dbuy-seller-a-${runTag}@aurivon.test`, name: `Seller A ${runTag}`, phone: null },
      { id: sellerBId, email: `dbuy-seller-b-${runTag}@aurivon.test`, name: `Seller B ${runTag}`, phone: null },
      { id: customerId, email: `dbuy-customer-${runTag}@aurivon.test`, name: `Customer ${runTag}`, phone: "9876543210" },
    ];
    for (const u of seededUsers) {
      await db.$executeRawUnsafe(`
        INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
        VALUES ('${u.id}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '${u.email}', 'hashed', now(), now(), now())
        ON CONFLICT (id) DO NOTHING;
      `);
      await db.profile.upsert({
        where: { id: u.id },
        update: { displayName: u.name, email: u.email, phone: u.phone, accountStatus: "active" },
        create: { id: u.id, displayName: u.name, email: u.email, phone: u.phone, accountStatus: "active" },
      });
    }

    // 2. Seed two active verified showrooms
    await db.shop.createMany({
      data: [
        {
          id: shopAId,
          displayName: `Artisan Fashion Hub ${runTag}`,
          slug: `artisan-fashion-${runTag}`,
          verificationStatus: "verified",
          sellingStatus: "active",
          deliveryEnabled: true,
        },
        {
          id: shopBId,
          displayName: `Deccan Silver Atelier ${runTag}`,
          slug: `deccan-silver-${runTag}`,
          verificationStatus: "verified",
          sellingStatus: "active",
          deliveryEnabled: true,
        },
      ],
    });

    await db.shopMembership.createMany({
      data: [
        { shopId: shopAId, userId: sellerAId, role: "owner", status: "active" },
        { shopId: shopBId, userId: sellerBId, role: "owner", status: "active" },
      ],
    });

    await db.shopBranch.createMany({
      data: [
        {
          id: branchAId,
          shopId: shopAId,
          name: "Shop A Main Flagship",
          slug: `bra-${runTag}`,
          isPrimary: true,
          status: "active",
          city: "Mumbai",
          state: "Maharashtra",
          pincode: "400001",
        },
        {
          id: branchBId,
          shopId: shopBId,
          name: "Shop B Heritage Gallery",
          slug: `brb-${runTag}`,
          isPrimary: true,
          status: "active",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411001",
        },
      ],
    });

    // 3. Configure Shop A and Shop B Module 09B home delivery rules via Seller Actions
    await mockSessionFor(sellerAId);
    const delA = await updateShopDeliverySettingsAction({
      shopId: shopAId,
      isEnabled: true,
      serviceablePincodes: ["400001", "400002"],
      rateType: "flat_rate",
      baseCharge: 120,
      freeShippingThreshold: 5000,
      allowAllPincodes: false,
      handlingDays: 2,
      courierPartner: "manual_dispatch",
    });
    expect(delA.success).toBe(true);

    await mockSessionFor(sellerBId);
    const delB = await updateShopDeliverySettingsAction({
      shopId: shopBId,
      isEnabled: true,
      serviceablePincodes: ["400001", "411001"],
      rateType: "flat_rate",
      baseCharge: 150,
      freeShippingThreshold: 10000,
      allowAllPincodes: false,
      handlingDays: 3,
      courierPartner: "manual_dispatch",
    });
    expect(delB.success).toBe(true);

    // 4. Create Customer Delivery Address via Customer Action
    await mockSessionFor(customerId);
    const addrRes = await createCustomerAddressAction({
      label: "Home",
      recipientName: `Customer ${runTag}`,
      phone: "9876543210",
      addressLine1: "42 Marine Drive Apartments",
      city: "Mumbai",
      state: "Maharashtra",
      postalCode: "400001",
      isDefault: true,
    });
    expect(addrRes.success).toBe(true);
    if (addrRes.success) {
      customerAddressId = addrRes.data.id;
    }

    // 5. Create Shop A products via Seller Actions
    await mockSessionFor(sellerAId);

    const artCreate = await createProductAction(shopAId, {
      title: `Meenakari Artificial Jhumkas ${runTag}`,
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      fulfilmentOptions: "both",
      deliveryLeadDays: 2,
      initialStockQuantity: 5,
      attributes: { metal_type: "Alloy / Fashion" },
    });
    if (!artCreate.success) throw new Error(`artCreate failed: ${artCreate.error.code} - ${artCreate.error.message}`);
    expect(artCreate.success).toBe(true);
    artificialProductId = artCreate.data.id;
    createdProductIds.push(artificialProductId);

    const artPrice = await upsertProductPricingProfileAction(shopAId, artificialProductId, {
      pricingMode: "manual_fixed",
      metalType: "fashion",
      manualSellingPrice: "2200",
      manualOverrideReason: "Standard fixed retail price",
      isPricingActive: true,
    });
    if (!artPrice.success) throw new Error(`artPrice failed: ${artPrice.error.code} - ${artPrice.error.message}`);
    expect(artPrice.success).toBe(true);

    const silverCreate = await createProductAction(shopAId, {
      title: `925 Sterling Silver Ring ${runTag}`,
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      fulfilmentOptions: "both",
      initialStockQuantity: 3,
      attributes: { metal_type: "Silver", purity: "925" },
    });
    if (!silverCreate.success) throw new Error(`silverCreate failed: ${silverCreate.error.code} - ${silverCreate.error.message}`);
    expect(silverCreate.success).toBe(true);
    silverProductId = silverCreate.data.id;
    createdProductIds.push(silverProductId);

    const silverPrice = await upsertProductPricingProfileAction(shopAId, silverProductId, {
      pricingMode: "manual_fixed",
      metalType: "silver",
      purityCode: "925",
      manualSellingPrice: "3400",
      manualOverrideReason: "Standard fixed retail price",
      isPricingActive: true,
    });
    if (!silverPrice.success) throw new Error(`silverPrice failed: ${silverPrice.error.code} - ${silverPrice.error.message}`);

    const goldCreate = await createProductAction(shopAId, {
      title: `22K Gold Bridals Kada ${runTag}`,
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      fulfilmentOptions: "collect_only",
      initialStockQuantity: 2,
      netWeight: 24,
      grossWeight: 25,
      attributes: { metal_type: "Gold", purity: "22K" },
    });
    if (!goldCreate.success) throw new Error(`goldCreate failed: ${goldCreate.error.code} - ${goldCreate.error.message}`);
    expect(goldCreate.success).toBe(true);
    goldQuoteProductId = goldCreate.data.id;
    createdProductIds.push(goldQuoteProductId);

    await upsertProductPricingProfileAction(shopAId, goldQuoteProductId, {
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "22K",
      netMetalWeight: "24",
      makingChargeType: "fixed",
      makingChargeValue: "15000",
      gstPercentage: "3",
      isPricingActive: true,
    });

    const customCreate = await createProductAction(shopAId, {
      title: `Custom Nameplate Oxidised Pendant ${runTag}`,
      status: "active",
      availabilityStatus: "made_to_order",
      stockMode: "made_to_order",
      trackInventory: false,
      fulfilmentOptions: "both",
      attributes: { metal_type: "Alloy / Fashion" },
    });
    if (!customCreate.success) throw new Error(`customCreate failed: ${customCreate.error.code} - ${customCreate.error.message}`);
    expect(customCreate.success).toBe(true);
    customProductId = customCreate.data.id;
    createdProductIds.push(customProductId);

    const customPrice = await upsertProductPricingProfileAction(shopAId, customProductId, {
      pricingMode: "manual_fixed",
      metalType: "fashion",
      manualSellingPrice: "1800",
      manualOverrideReason: "Custom made-to-order base estimate",
      isPricingActive: true,
    });
    if (!customPrice.success) throw new Error(`customPrice failed: ${customPrice.error.code} - ${customPrice.error.message}`);

    const oosCreate = await createProductAction(shopAId, {
      title: `Out of Stock Pearl Haar ${runTag}`,
      status: "active",
      availabilityStatus: "out_of_stock",
      stockMode: "standard",
      trackInventory: true,
      fulfilmentOptions: "both",
      initialStockQuantity: 0,
      attributes: { metal_type: "Alloy / Fashion" },
    });
    if (!oosCreate.success) throw new Error(`oosCreate failed: ${oosCreate.error.code} - ${oosCreate.error.message}`);
    expect(oosCreate.success).toBe(true);
    oosProductId = oosCreate.data.id;
    createdProductIds.push(oosProductId);

    const oosPrice = await upsertProductPricingProfileAction(shopAId, oosProductId, {
      pricingMode: "manual_fixed",
      metalType: "fashion",
      manualSellingPrice: "2600",
      manualOverrideReason: "Standard fixed retail price",
      isPricingActive: true,
    });
    if (!oosPrice.success) throw new Error(`oosPrice failed: ${oosPrice.error.code} - ${oosPrice.error.message}`);

    const unpricedCreate = await createProductAction(shopAId, {
      title: `Unpriced Temple Brass Bangle ${runTag}`,
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      fulfilmentOptions: "both",
      initialStockQuantity: 2,
      attributes: { metal_type: "Alloy / Fashion" },
    });
    if (!unpricedCreate.success) throw new Error(`unpricedCreate failed: ${unpricedCreate.error.code} - ${unpricedCreate.error.message}`);
    expect(unpricedCreate.success).toBe(true);
    unpricedProductId = unpricedCreate.data.id;
    createdProductIds.push(unpricedProductId);

    const collectCreate = await createProductAction(shopAId, {
      title: `Showroom Only Kundan Bangles ${runTag}`,
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      fulfilmentOptions: "collect_only",
      initialStockQuantity: 3,
      attributes: { metal_type: "Alloy / Fashion" },
    });
    if (!collectCreate.success) throw new Error(`collectCreate failed: ${collectCreate.error.code} - ${collectCreate.error.message}`);
    expect(collectCreate.success).toBe(true);
    collectOnlyProductId = collectCreate.data.id;
    createdProductIds.push(collectOnlyProductId);

    const collectPrice = await upsertProductPricingProfileAction(shopAId, collectOnlyProductId, {
      pricingMode: "manual_fixed",
      metalType: "fashion",
      manualSellingPrice: "1500",
      manualOverrideReason: "Standard fixed retail price",
      isPricingActive: true,
    });
    if (!collectPrice.success) throw new Error(`collectPrice failed: ${collectPrice.error.code} - ${collectPrice.error.message}`);

    // 6. Create Shop B ready-to-buy product for Multi-Vendor Cart Checkout test
    await mockSessionFor(sellerBId);
    const shopBCreate = await createProductAction(shopBId, {
      title: `Silver Filigree Jhumka ${runTag}`,
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      fulfilmentOptions: "both",
      initialStockQuantity: 2,
      attributes: { metal_type: "Silver", purity: "925" },
    });
    if (!shopBCreate.success) throw new Error(`shopBCreate failed: ${shopBCreate.error.code} - ${shopBCreate.error.message}`);
    expect(shopBCreate.success).toBe(true);
    shopBArtificialProductId = shopBCreate.data.id;
    createdProductIds.push(shopBArtificialProductId);

    const shopBPrice = await upsertProductPricingProfileAction(shopBId, shopBArtificialProductId, {
      pricingMode: "manual_fixed",
      metalType: "silver",
      manualSellingPrice: "4100",
      manualOverrideReason: "Standard fixed retail price",
      isPricingActive: true,
    });
    if (!shopBPrice.success) throw new Error(`shopBPrice failed: ${shopBPrice.error.code} - ${shopBPrice.error.message}`);

    // 7. Seed a valid accepted Quotation for scenario 9 (existing quotation checkout compatibility)
    const enquiry = await db.enquiry.create({
      data: {
        referenceNumber: `ENQ-DBUY-${runTag}`.toUpperCase(),
        shopId: shopAId,
        productId: goldQuoteProductId,
        customerId,
        status: "quoted",
        enquiryType: "product_enquiry",
        message: "Requesting final bridal quote",
        customerName: `Customer ${runTag}`,
        customerEmail: `dbuy-customer-${runTag}@aurivon.test`,
      },
    });
    const quote = await db.quotation.create({
      data: {
        quotationGroupId: randomUUID(),
        quotationNumber: `QT-DBUY-${runTag}`.toUpperCase(),
        versionNumber: 1,
        enquiryId: enquiry.id,
        shopId: shopAId,
        productId: goldQuoteProductId,
        customerId,
        pricingMode: "manual_fixed",
        calculatedPreTax: 186407.77,
        calculatedTax: 5592.23,
        calculatedTotal: 192000,
        adjustedTotal: 192000,
        validityHours: 168,
        currency: "INR",
        status: "accepted",
        acceptedAt: new Date(),
        validUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        sellerNotes: "Includes BIS hallmarking and insured showroom handover",
        createdBy: sellerAId,
      },
    });
    quotationId = quote.id;
  });

  afterAll(async () => {
    vi.mocked(getCurrentSession).mockReset();
    // Entities use isolated runTag; skip deleting immutable append-only ledger records (inventory_movements) and their RESTRICT parents.
  });

  it("Scenario 1: Artificial ready-to-buy jewellery surfaces for Direct Buy and completes Home Delivery checkout with Module 09B shipping", async () => {
    vi.mocked(getCurrentSession).mockResolvedValue(null);

    const searchRes = await searchPublicCatalogueAction({
      q: `Meenakari Artificial Jhumkas ${runTag}`,
    });
    expect(searchRes.success).toBe(true);
    if (searchRes.success) {
      const hit = searchRes.data.products.find((p) => p.id === artificialProductId);
      expect(hit).toBeDefined();
      const policy = resolveProductPurchasePolicy(hit!);
      expect(policy.canDirectBuy).toBe(true);
      expect(policy.supportsDelivery).toBe(true);
      expect(hit!.metadata).toEqual({});
      expect(hit!.pricing).toEqual({});
    }

    await mockSessionFor(customerId);

    const serviceCheck = await checkDeliveryServiceabilityAction({
      shopId: shopAId,
      destinationPincode: "400001",
      orderSubtotal: 2200,
    });
    expect(serviceCheck.success).toBe(true);
    if (serviceCheck.success) {
      expect(serviceCheck.data.isAvailable).toBe(true);
      expect(serviceCheck.data.shippingCharge).toBe(120);
    }

    const orderRes = await checkoutProductAction({
      productId: artificialProductId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId,
      idempotencyKey: `dbuy-art-${runTag}`,
    });
    expect(orderRes.success).toBe(true);
    if (orderRes.success) {
      createdOrderIds.push(orderRes.data.id);
      expect(orderRes.data.fulfilmentType).toBe("home_delivery");
      expect(orderRes.data.subtotalAmount).toBe(2200);
      expect(orderRes.data.shippingAmount).toBe(120);
      expect(orderRes.data.totalAmount).toBe(2320);
    }
  });

  it("Scenario 2: Non-gold silver jewellery resolves as Direct Buy eligible and checks out cleanly", async () => {
    await mockSessionFor(customerId);
    const pub = await getPublicProductByIdAction(silverProductId);
    expect(pub.success).toBe(true);
    if (pub.success) {
      const policy = resolveProductPurchasePolicy(pub.data);
      expect(policy.canDirectBuy).toBe(true);
      expect(policy.isGoldMaterial).toBe(false);
    }

    const res = await checkoutProductAction({
      productId: silverProductId,
      quantity: 1,
      fulfilmentType: "in_store_collection",
      branchId: branchAId,
      idempotencyKey: `dbuy-silver-${runTag}`,
    });
    expect(res.success).toBe(true);
    if (res.success) {
      createdOrderIds.push(res.data.id);
      expect(res.data.totalAmount).toBe(3400);
    }
  });

  it("Scenario 3: Gold quotation/dynamic-rate product stays Request Quotation and blocks Direct Buy checkout", async () => {
    await mockSessionFor(customerId);
    const pub = await getPublicProductByIdAction(goldQuoteProductId);
    expect(pub.success).toBe(true);
    if (pub.success) {
      const policy = resolveProductPurchasePolicy(pub.data);
      expect(policy.canDirectBuy).toBe(false);
      expect(policy.canRequestQuotation).toBe(true);
    }

    const blocked = await checkoutProductAction({
      productId: goldQuoteProductId,
      quantity: 1,
      fulfilmentType: "in_store_collection",
      branchId: branchAId,
    });
    expect(blocked.success).toBe(false);
  });

  it("Scenario 4: Custom made-to-order non-gold jewellery requires quotation and rejects direct checkout", async () => {
    await mockSessionFor(customerId);
    const pub = await getPublicProductByIdAction(customProductId);
    expect(pub.success).toBe(true);
    if (pub.success) {
      const policy = resolveProductPurchasePolicy(pub.data);
      expect(policy.isCustomOrMadeToOrder).toBe(true);
      expect(policy.canDirectBuy).toBe(false);
      expect(policy.canRequestQuotation).toBe(true);
    }

    const blocked = await checkoutProductAction({
      productId: customProductId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId,
    });
    expect(blocked.success).toBe(false);
  });

  it("Scenario 5: Out-of-stock product cannot be purchased directly", async () => {
    await mockSessionFor(customerId);
    const blocked = await checkoutProductAction({
      productId: oosProductId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId,
    });
    expect(blocked.success).toBe(false);
  });

  it("Scenario 6: Unpriced product cannot be purchased directly", async () => {
    await mockSessionFor(customerId);
    const blocked = await checkoutProductAction({
      productId: unpricedProductId,
      quantity: 1,
      fulfilmentType: "in_store_collection",
      branchId: branchAId,
    });
    expect(blocked.success).toBe(false);
  });

  it("Scenario 7: Delivery-disabled collect_only item blocks home delivery checkout while permitting showroom collection", async () => {
    await mockSessionFor(customerId);
    const pub = await getPublicProductByIdAction(collectOnlyProductId);
    expect(pub.success).toBe(true);
    if (pub.success) {
      const policy = resolveProductPurchasePolicy(pub.data);
      expect(policy.canDirectBuy).toBe(true);
      expect(policy.supportsDelivery).toBe(false);
      expect(policy.supportsCollection).toBe(true);
    }

    const blockedDelivery = await checkoutProductAction({
      productId: collectOnlyProductId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId,
    });
    expect(blockedDelivery.success).toBe(false);

    const okCollection = await checkoutProductAction({
      productId: collectOnlyProductId,
      quantity: 1,
      fulfilmentType: "in_store_collection",
      branchId: branchAId,
      idempotencyKey: `dbuy-collect-${runTag}`,
    });
    expect(okCollection.success).toBe(true);
    if (okCollection.success) {
      createdOrderIds.push(okCollection.data.id);
    }
  });

  it("Scenario 8: Seller explicit purchaseMode toggle updates public purchasing policy and checkout enforcement", async () => {
    await mockSessionFor(sellerAId);
    const toggleQuote = await updateProductAction(shopAId, silverProductId, {
      purchaseMode: "quote_only",
    });
    expect(toggleQuote.success).toBe(true);

    await mockSessionFor(customerId);
    const pubAfterQuote = await getPublicProductByIdAction(silverProductId);
    expect(pubAfterQuote.success).toBe(true);
    if (pubAfterQuote.success) {
      expect(resolveProductPurchasePolicy(pubAfterQuote.data).canDirectBuy).toBe(false);
    }

    const blockedNow = await checkoutProductAction({
      productId: silverProductId,
      quantity: 1,
      fulfilmentType: "in_store_collection",
      branchId: branchAId,
    });
    expect(blockedNow.success).toBe(false);

    // Restore to both
    await mockSessionFor(sellerAId);
    await updateProductAction(shopAId, silverProductId, { purchaseMode: "both" });
  });

  it("Scenario 9: Existing quotation conversion and showroom collection handover remain intact", async () => {
    await mockSessionFor(customerId);
    const conv = await convertQuotationToOrderAction({
      quotationId,
      branchId: branchAId,
      idempotencyKey: `dbuy-quote-${runTag}`,
    });
    expect(conv.success).toBe(true);
    if (!conv.success) return;
    createdOrderIds.push(conv.data.id);
    expect(conv.data.totalAmount).toBe(192000);

    await db.order.update({
      where: { id: conv.data.id },
      data: { status: "payment_confirmed", paymentStatus: "paid" },
    });

    await mockSessionFor(sellerAId);
    const accepted = await updateSellerOrderStatusAction(shopAId, {
      orderId: conv.data.id,
      toStatus: "seller_accepted",
      expectedVersion: conv.data.version,
    });
    expect(accepted.success).toBe(true);
    if (!accepted.success) return;

    const ready = await updateSellerOrderStatusAction(shopAId, {
      orderId: conv.data.id,
      toStatus: "ready_for_collection",
      expectedVersion: accepted.data.version,
    });
    expect(ready.success).toBe(true);

    const collected = await completeOrderCollectionAction(shopAId, {
      orderId: conv.data.id,
      collectionPassCode: conv.data.collectionPassCode,
    });
    expect(collected.success).toBe(true);
    if (collected.success) {
      expect(collected.data.status).toBe("completed");
    }
  });

  it("Scenario 10: Multi-vendor cart checkout splits orders per showroom, applies shipping rules, and prevents overselling", async () => {
    await mockSessionFor(customerId);

    const cartInspect = await getCheckoutCartProductsAction([
      artificialProductId,
      shopBArtificialProductId,
    ]);
    expect(cartInspect.success).toBe(true);
    if (cartInspect.success) {
      expect(cartInspect.data).toHaveLength(2);
      expect(cartInspect.data.every((i) => i.canDirectBuy)).toBe(true);
    }

    // Attempt to oversell Shop B item (only 2 in stock)
    const oversell = await checkoutMultiVendorAction({
      items: [
        {
          productId: shopBArtificialProductId,
          quantity: 3,
          fulfilmentType: "home_delivery",
          customerAddressId,
        },
      ],
    });
    expect(oversell.success).toBe(false);

    // Valid multi-vendor checkout across Shop A (artificial) & Shop B (silver)
    const multiRes = await checkoutMultiVendorAction({
      items: [
        {
          productId: artificialProductId,
          quantity: 1,
          fulfilmentType: "home_delivery",
          customerAddressId,
        },
        {
          productId: shopBArtificialProductId,
          quantity: 1,
          fulfilmentType: "home_delivery",
          customerAddressId,
        },
      ],
      idempotencyKey: `dbuy-multi-${runTag}`,
    });
    expect(multiRes.success).toBe(true);
    if (multiRes.success) {
      for (const o of multiRes.data.orders) {
        createdOrderIds.push(o.id);
      }
      expect(multiRes.data.orders).toHaveLength(2);
      const orderA = multiRes.data.orders.find((o) => o.shopId === shopAId)!;
      const orderB = multiRes.data.orders.find((o) => o.shopId === shopBId)!;
      expect(orderA.shippingAmount).toBe(120);
      expect(orderA.totalAmount).toBe(2320);
      expect(orderB.shippingAmount).toBe(150);
      expect(orderB.totalAmount).toBe(4250);
    }
  });
});
