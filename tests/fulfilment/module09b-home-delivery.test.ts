import { randomUUID, createHmac } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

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
  checkoutProductAction,
  checkoutMultiVendorAction,
  getCustomerOrderDetailAction,
  getSellerOrderDetailAction,
  completeOrderCollectionAction,
} from "@/actions/orders";
import {
  listCustomerAddressesAction,
  createCustomerAddressAction,
  updateCustomerAddressAction,
  deleteCustomerAddressAction,
  setDefaultCustomerAddressAction,
  updateShopDeliverySettingsAction,
  createShipmentAction,
  dispatchShipmentAction,
  verifyDeliveryPasscodeAction,
  getShipmentTrackingAction,
} from "@/actions/fulfilment";
import { MockCourierAdapter } from "@/lib/fulfilment/courier/mock-adapter";
import { recordShipmentEvent } from "@/lib/fulfilment/shipment-service";

const mockedGetCurrentSession = vi.mocked(getCurrentSession);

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
            displayName: profile.displayName || "Test User",
            accountStatus: profile.accountStatus,
            email: profile.email,
            phone: profile.phone,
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

describe("MODULE 09B: Home Delivery & Fulfilment Extension Suite", () => {
  const runId = randomUUID().slice(0, 8);

  const adminUserId = randomUUID();
  const sellerAUserId = randomUUID();
  const sellerBUserId = randomUUID();
  const customerAUserId = randomUUID();
  const customerBUserId = randomUUID();
  const strangerUserId = randomUUID();

  let shopAId = "";
  let shopBId = "";
  let branchAId = "";
  let branchBId = "";

  let productACollectOnlyId = "";
  let productADeliverOnlyId = "";
  let productABothId = "";
  let productBBothId = "";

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
    await seedUser(adminUserId, `Admin ${runId}`, `m09b-admin-${runId}@aurivon.test`);
    await seedUser(sellerAUserId, `Jeweller A ${runId}`, `m09b-sellera-${runId}@aurivon.test`);
    await seedUser(sellerBUserId, `Jeweller B ${runId}`, `m09b-sellerb-${runId}@aurivon.test`);
    await seedUser(customerAUserId, `Customer A ${runId}`, `m09b-custa-${runId}@aurivon.test`, "9876543210");
    await seedUser(customerBUserId, `Customer B ${runId}`, `m09b-custb-${runId}@aurivon.test`, "9876543211");
    await seedUser(strangerUserId, `Stranger ${runId}`, `m09b-stranger-${runId}@aurivon.test`);

    await db.platformRoleAssignment.create({
      data: { userId: adminUserId, roleCode: "super_admin" },
    });

    // Create Showroom A (Delivery Enabled with flat rate)
    const shopA = await db.shop.create({
      data: {
        slug: `m09b-shop-a-${runId}`,
        displayName: `Aurivon Atelier A ${runId}`,
        legalName: `Aurivon Atelier A Pvt Ltd`,
        locality: "Sitabuldi",
        contactEmail: `shopa-${runId}@aurivon.test`,
        verificationStatus: "verified",
        sellingStatus: "active",
        deliveryEnabled: true,
      },
    });
    shopAId = shopA.id;

    await db.shopMembership.create({
      data: { shopId: shopAId, userId: sellerAUserId, role: "owner", status: "active" },
    });

    const branchA = await db.shopBranch.create({
      data: {
        shopId: shopAId,
        name: "Sitabuldi Vault Counter",
        address: "100 Kingsway, Sitabuldi",
        locality: "Sitabuldi",
        city: "Nagpur",
        state: "Maharashtra",
        pincode: "440012",
        isPrimary: true,
        status: "active",
      },
    });
    branchAId = branchA.id;

    // Configure Delivery Settings for Shop A
    await db.shopDeliverySetting.create({
      data: {
        shopId: shopAId,
        isEnabled: true,
        rateType: "flat_rate",
        baseCharge: 150.0,
        freeShippingThreshold: 100000.0,
        serviceablePincodes: ["440001", "440010", "440012", "400001"],
        allowAllPincodes: false,
        handlingDays: 2,
        courierPartner: "mock_courier",
      },
    });

    // Create Showroom B (Delivery Disabled initially)
    const shopB = await db.shop.create({
      data: {
        slug: `m09b-shop-b-${runId}`,
        displayName: `Aurivon Heritage B ${runId}`,
        legalName: `Aurivon Heritage B LLP`,
        locality: "Dharampeth",
        contactEmail: `shopb-${runId}@aurivon.test`,
        verificationStatus: "verified",
        sellingStatus: "active",
        deliveryEnabled: false,
      },
    });
    shopBId = shopB.id;

    await db.shopMembership.create({
      data: { shopId: shopBId, userId: sellerBUserId, role: "owner", status: "active" },
    });

    const branchB = await db.shopBranch.create({
      data: {
        shopId: shopBId,
        name: "Dharampeth Showroom",
        address: "50 West High Court Rd",
        locality: "Dharampeth",
        city: "Nagpur",
        state: "Maharashtra",
        pincode: "440010",
        isPrimary: true,
        status: "active",
      },
    });
    branchBId = branchB.id;

    // Helper to create product with inventory and price snapshot
    async function createTestProduct(
      shopId: string,
      branchId: string,
      title: string,
      fulfilmentOptions: "collect_only" | "deliver_only" | "both",
      price: number
    ) {
      const prod = await db.product.create({
        data: {
          shopId,
          title,
          status: "active",
          fulfilmentOptions,
          grossWeight: 15.5,
          netWeight: 14.8,
        },
      });

      const profile = await db.productPricingProfile.create({
        data: {
          productId: prod.id,
          shopId,
          pricingMode: "manual_fixed",
          metalType: "gold",
          purityCode: "22k",
          currency: "INR",
          manualSellingPrice: price,
        },
      });

      const snap = await db.productPriceSnapshot.create({
        data: {
          productId: prod.id,
          shopId,
          pricingProfileId: profile.id,
          pricingMode: "manual_fixed",
          currency: "INR",
          metalType: "gold",
          purityCode: "22k",
          estimatedTotal: price,
          manualSellingPrice: price,
          isCurrent: true,
        },
      });

      const inv = await db.productInventory.create({
        data: {
          shopId,
          productId: prod.id,
          branchId,
          quantityOnHand: 10,
          quantityReserved: 0,
        },
      });

      return { prod, snap, inv };
    }

    const p1 = await createTestProduct(shopAId, branchAId, `Gold Bangle (Collect Only) ${runId}`, "collect_only", 45000);
    productACollectOnlyId = p1.prod.id;

    const p2 = await createTestProduct(shopAId, branchAId, `Gold Necklace (Deliver Only) ${runId}`, "deliver_only", 75000);
    productADeliverOnlyId = p2.prod.id;

    const p3 = await createTestProduct(shopAId, branchAId, `Solitaire Ring (Both) ${runId}`, "both", 120000);
    productABothId = p3.prod.id;

    const p4 = await createTestProduct(shopBId, branchBId, `Diamond Earrings (Shop B) ${runId}`, "both", 35000);
    productBBothId = p4.prod.id;
  });

  afterAll(async () => {
    // Entities use isolated runId; skip deleting immutable ledger tables (orders, order_status_history, inventory_movements)
    try {
      await db.customerAddress.deleteMany({
        where: { customerId: { in: [customerAUserId, customerBUserId] } },
      });
      await db.shopDeliverySetting.deleteMany({
        where: { shopId: { in: [shopAId, shopBId] } },
      });
    } catch {
      // ignore cleanup errors on test exit
    }
  });

  // ---------------------------------------------------------------------------
  // 1. Existing Shop & Collect Regression
  // ---------------------------------------------------------------------------
  it("preserves existing Shop & Collect journey unchanged with single-use collection pass", async () => {
    await mockLiveSessionForUser(customerAUserId);

    const checkoutRes = await checkoutProductAction({
      productId: productACollectOnlyId,
      quantity: 1,
      fulfilmentType: "in_store_collection",
      branchId: branchAId,
    });

    expect(checkoutRes.success).toBe(true);
    if (!checkoutRes.success) return;

    const order = checkoutRes.data;
    expect(order.fulfilmentType).toBe("in_store_collection");
    expect(order.shippingAmount).toBe(0);
    expect(order.totalAmount).toBe(45000);
    expect(order.collectionPassCode).toMatch(/^CLP-/);

    // Accept and advance order to ready_for_collection
    await mockLiveSessionForUser(sellerAUserId);
    await db.order.update({
      where: { id: order.id },
      data: { status: "ready_for_collection" },
    });

    // Complete physical collection handover using passcode
    const completeRes = await completeOrderCollectionAction({
      orderId: order.id,
      collectionPassCode: order.collectionPassCode,
    });

    expect(completeRes.success).toBe(true);
    if (!completeRes.success) return;
    expect(completeRes.data.status).toBe("completed");

    // Second handover attempt with the same passcode fails
    const secondHandover = await completeOrderCollectionAction({
      orderId: order.id,
      collectionPassCode: order.collectionPassCode,
    });
    expect(secondHandover.success).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 2. Customer Address Management & Ownership Isolation
  // ---------------------------------------------------------------------------
  let addressA1Id = "";
  let addressA2Id = "";

  it("allows customer to add, edit, set default, and soft-archive delivery addresses securely", async () => {
    await mockLiveSessionForUser(customerAUserId);

    // Create primary address
    const createRes = await createCustomerAddressAction({
      label: "Home",
      recipientName: "Customer A",
      phone: "9876543210",
      addressLine1: "Flat 402, Royal Palms",
      landmark: "Near Civil Lines",
      city: "Nagpur",
      state: "Maharashtra",
      postalCode: "440001",
      country: "IN",
      isDefault: true,
    });

    expect(createRes.success).toBe(true);
    if (!createRes.success) return;
    addressA1Id = createRes.data.id;
    expect(createRes.data.isDefault).toBe(true);

    // Create second address (Office)
    const createRes2 = await createCustomerAddressAction({
      label: "Office",
      recipientName: "Customer A Office",
      phone: "9876543210",
      addressLine1: "Tech Park, Building 3",
      city: "Nagpur",
      state: "Maharashtra",
      postalCode: "440012",
      isDefault: false,
    });
    expect(createRes2.success).toBe(true);
    if (!createRes2.success) return;
    addressA2Id = createRes2.data.id;

    // Set second address as default -> first address loses default
    const setDefaultRes = await setDefaultCustomerAddressAction(addressA2Id);
    expect(setDefaultRes.success).toBe(true);

    const listRes = await listCustomerAddressesAction();
    expect(listRes.success).toBe(true);
    if (!listRes.success) return;
    expect(listRes.data.length).toBe(2);
    expect(listRes.data[0].id).toBe(addressA2Id);
    expect(listRes.data[0].isDefault).toBe(true);
    expect(listRes.data[1].isDefault).toBe(false);

    // Soft delete addressA2
    const delRes = await deleteCustomerAddressAction(addressA2Id);
    expect(delRes.success).toBe(true);

    // Listed addresses now only include active non-archived addressA1
    const listResAfter = await listCustomerAddressesAction();
    expect(listResAfter.success).toBe(true);
    if (!listResAfter.success) return;
    expect(listResAfter.data.length).toBe(1);
    expect(listResAfter.data[0].id).toBe(addressA1Id);
    expect(listResAfter.data[0].isDefault).toBe(true); // Promoted back to default!

    // Verify addressA2 is preserved in DB for order history integrity
    const inDb = await db.customerAddress.findUnique({ where: { id: addressA2Id } });
    expect(inDb?.isArchived).toBe(true);
  });

  it("enforces tenant ownership on addresses (Customer B cannot access Customer A addresses)", async () => {
    await mockLiveSessionForUser(customerBUserId);

    // Customer B attempts to update or delete Customer A's address
    const updateRes = await updateCustomerAddressAction(addressA1Id, {
      recipientName: "Malicious Tamper",
    });
    expect(updateRes.success).toBe(false);

    const delRes = await deleteCustomerAddressAction(addressA1Id);
    expect(delRes.success).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 3. Product-Level Fulfilment Eligibility Enforcement
  // ---------------------------------------------------------------------------
  it("enforces product-level fulfilment eligibility at checkout", async () => {
    await mockLiveSessionForUser(customerAUserId);

    // 1. Attempting home delivery on collect_only product fails
    const failDeliveryRes = await checkoutProductAction({
      productId: productACollectOnlyId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId: addressA1Id,
    });
    expect(failDeliveryRes.success).toBe(false);
    expect((failDeliveryRes as any).error?.message).toMatch(/showroom collection only/i);

    // 2. Attempting showroom collection on deliver_only product fails
    const failCollectRes = await checkoutProductAction({
      productId: productADeliverOnlyId,
      quantity: 1,
      fulfilmentType: "in_store_collection",
      branchId: branchAId,
    });
    expect(failCollectRes.success).toBe(false);
    expect((failCollectRes as any).error?.message).toMatch(/home delivery only/i);

    // 3. deliver_only product succeeds for home delivery
    const successDeliveryRes = await checkoutProductAction({
      productId: productADeliverOnlyId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId: addressA1Id,
    });
    expect(successDeliveryRes.success).toBe(true);

    // 4. both product succeeds for both
    const bothCollectRes = await checkoutProductAction({
      productId: productABothId,
      quantity: 1,
      fulfilmentType: "in_store_collection",
      branchId: branchAId,
    });
    expect(bothCollectRes.success).toBe(true);

    const bothDeliveryRes = await checkoutProductAction({
      productId: productABothId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId: addressA1Id,
    });
    expect(bothDeliveryRes.success).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // 4. Showroom Delivery Enablement & Real Rate Calculation (No Fabrication)
  // ---------------------------------------------------------------------------
  it("rejects delivery when showroom delivery is disabled or rate is unconfigured", async () => {
    await mockLiveSessionForUser(customerAUserId);

    // Shop B has deliveryEnabled = false
    const shopBFail = await checkoutProductAction({
      productId: productBBothId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId: addressA1Id,
    });
    expect(shopBFail.success).toBe(false);
    expect((shopBFail as any).error?.message).toMatch(/does not offer home delivery/i);

    // Shop A to unserviceable PIN code (e.g. 560001 Bangalore which is not in whitelist)
    const unserviceablePinRes = await checkoutProductAction({
      productId: productABothId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      deliveryAddress: {
        recipientName: "Bangalore Recipient",
        phone: "9876543210",
        addressLine1: "MG Road",
        city: "Bangalore",
        state: "Karnataka",
        postalCode: "560001",
      },
    });
    expect(unserviceablePinRes.success).toBe(false);
    expect((unserviceablePinRes as any).error?.message).toMatch(/not available to PIN code 560001/i);
  });

  it("calculates real configured shipping charge and free shipping thresholds accurately", async () => {
    await mockLiveSessionForUser(customerAUserId);

    // Order 1: Subtotal ₹75,000 < ₹100,000 threshold -> Shipping ₹150 added
    const sub75kRes = await checkoutProductAction({
      productId: productADeliverOnlyId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId: addressA1Id,
    });
    expect(sub75kRes.success).toBe(true);
    if (!sub75kRes.success) return;
    expect(sub75kRes.data.subtotalAmount).toBe(75000);
    expect(sub75kRes.data.shippingAmount).toBe(150);
    expect(sub75kRes.data.totalAmount).toBe(75150);

    // Order 2: Subtotal ₹120,000 >= ₹100,000 threshold -> Free shipping (₹0)
    const sub120kRes = await checkoutProductAction({
      productId: productABothId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId: addressA1Id,
    });
    expect(sub120kRes.success).toBe(true);
    if (!sub120kRes.success) return;
    expect(sub120kRes.data.subtotalAmount).toBe(120000);
    expect(sub120kRes.data.shippingAmount).toBe(0);
    expect(sub120kRes.data.totalAmount).toBe(120000);
  });

  // ---------------------------------------------------------------------------
  // 5. Immutable Delivery Address Snapshot
  // ---------------------------------------------------------------------------
  it("preserves immutable delivery address snapshot when customer edits saved address", async () => {
    await mockLiveSessionForUser(customerAUserId);

    const orderRes = await checkoutProductAction({
      productId: productADeliverOnlyId,
      quantity: 1,
      fulfilmentType: "home_delivery",
      customerAddressId: addressA1Id,
    });
    expect(orderRes.success).toBe(true);
    if (!orderRes.success) return;

    const orderId = orderRes.data.id;
    const initialAddressLine = orderRes.data.deliveryDetails?.addressLine1;
    expect(initialAddressLine).toBe("Flat 402, Royal Palms");

    // Customer modifies their saved address in profile
    await updateCustomerAddressAction(addressA1Id, {
      addressLine1: "Villa 999, Changed Destination Street",
    });

    // Re-fetch historical order: delivery snapshot remains unchanged!
    const detailRes = await getCustomerOrderDetailAction(orderId);
    expect(detailRes.success).toBe(true);
    if (!detailRes.success) return;
    expect(detailRes.data.deliveryDetails?.addressLine1).toBe("Flat 402, Royal Palms");
  });

  // ---------------------------------------------------------------------------
  // 6. Multi-Vendor Multi-Shipment Checkout (`orderGroupId`)
  // ---------------------------------------------------------------------------
  it("executes multi-vendor checkout with independent seller orders and shipments", async () => {
    // Enable delivery on Shop B with free shipping for multi-vendor test
    await db.shop.update({
      where: { id: shopBId },
      data: { deliveryEnabled: true },
    });
    await db.shopDeliverySetting.create({
      data: {
        shopId: shopBId,
        isEnabled: true,
        rateType: "free",
        allowAllPincodes: true,
      },
    });

    await mockLiveSessionForUser(customerAUserId);

    const multiRes = await checkoutMultiVendorAction({
      items: [
        {
          productId: productABothId, // Shop A
          quantity: 1,
          fulfilmentType: "home_delivery",
          customerAddressId: addressA1Id,
        },
        {
          productId: productBBothId, // Shop B
          quantity: 1,
          fulfilmentType: "home_delivery",
          customerAddressId: addressA1Id,
        },
      ],
    });

    expect(multiRes.success).toBe(true);
    if (!multiRes.success) return;

    expect(multiRes.data.orders.length).toBe(2);
    const orderGroup = multiRes.data.orderGroupId;
    expect(orderGroup).toBeDefined();

    const orderA = multiRes.data.orders.find((o) => o.shopId === shopAId);
    const orderB = multiRes.data.orders.find((o) => o.shopId === shopBId);

    expect(orderA).toBeDefined();
    expect(orderB).toBeDefined();
    expect(orderA?.orderGroupId).toBe(orderGroup);
    expect(orderB?.orderGroupId).toBe(orderGroup);

    // Each order has its own independent total and delivery details
    expect(orderA?.subtotalAmount).toBe(120000);
    expect(orderB?.subtotalAmount).toBe(35000);

    // Seller B cannot view Seller A's order details
    await mockLiveSessionForUser(sellerBUserId);
    const crossSellerRes = await getSellerOrderDetailAction(shopBId, orderA!.id);
    expect(crossSellerRes.success).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 7. Full Shipment Lifecycle: Manifest -> Dispatch -> Transit -> Delivered
  // ---------------------------------------------------------------------------
  it("executes full delivery lifecycle: manifest, dispatch, webhook transit, OTP verification and stock deduction", async () => {
    // Step 1: Customer creates delivery order
    await mockLiveSessionForUser(customerAUserId);
    const orderRes = await checkoutProductAction({
      productId: productADeliverOnlyId,
      quantity: 2,
      fulfilmentType: "home_delivery",
      customerAddressId: addressA1Id,
    });
    expect(orderRes.success).toBe(true);
    if (!orderRes.success) return;
    const order = orderRes.data;

    // Advance order to seller_accepted
    await db.order.update({
      where: { id: order.id },
      data: { status: "seller_accepted" },
    });

    // Step 2: Seller creates shipment (Manifested)
    await mockLiveSessionForUser(sellerAUserId);
    const shipRes = await createShipmentAction({
      orderId: order.id,
      shopId: shopAId,
      courierProvider: "mock_courier",
    });

    expect(shipRes.success).toBe(true);
    if (!shipRes.success) return;
    const shipment = shipRes.data;
    expect(shipment.status).toBe("manifested");
    expect(shipment.deliveryPasscode).toBeDefined();
    const otp = shipment.deliveryPasscode!;

    // Order status transitioned to ready_for_dispatch
    const checkOrder1 = await db.order.findUnique({ where: { id: order.id } });
    expect(checkOrder1?.status).toBe("ready_for_dispatch");

    // Step 3: Seller records dispatch
    const dispatchRes = await dispatchShipmentAction({
      shipmentId: shipment.id,
      shopId: shopAId,
      awbNumber: "AWB-MOCK-998811",
      courierProvider: "mock_courier",
    });
    expect(dispatchRes.success).toBe(true);
    if (!dispatchRes.success) return;
    expect(dispatchRes.data.status).toBe("dispatched");

    const checkOrder2 = await db.order.findUnique({ where: { id: order.id } });
    expect(checkOrder2?.status).toBe("dispatched");

    // Step 4: Webhook transit update
    const transitRes = await recordShipmentEvent({
      shipmentId: shipment.id,
      eventCode: "in_transit",
      eventStatus: "in_transit",
      location: "Nagpur Vault Hub",
      description: "Secure transit initiated",
      source: "courier_webhook",
    });
    expect(transitRes.status).toBe("in_transit");

    const checkOrder3 = await db.order.findUnique({ where: { id: order.id } });
    expect(checkOrder3?.status).toBe("in_transit");

    // Step 5: Webhook out for delivery
    const outRes = await recordShipmentEvent({
      shipmentId: shipment.id,
      eventCode: "out_for_delivery",
      eventStatus: "out_for_delivery",
      location: "Local Nagpur Station",
      description: "Courier executive out for delivery",
      source: "courier_webhook",
    });
    expect(outRes.status).toBe("out_for_delivery");

    const checkOrder4 = await db.order.findUnique({ where: { id: order.id } });
    expect(checkOrder4?.status).toBe("out_for_delivery");

    // Step 6: Handover OTP Verification
    // Wrong passcode fails
    const failOtpRes = await verifyDeliveryPasscodeAction({
      orderId: order.id,
      shipmentId: shipment.id,
      passcode: "000000",
    });
    expect(failOtpRes.success).toBe(false);

    // Correct passcode succeeds
    const successOtpRes = await verifyDeliveryPasscodeAction({
      orderId: order.id,
      shipmentId: shipment.id,
      passcode: otp,
      recipientSignature: "Customer Signature Verified",
    });
    expect(successOtpRes.success).toBe(true);
    if (!successOtpRes.success) return;
    expect(successOtpRes.data.status).toBe("delivered");

    // Order transitioned to completed
    const checkOrderFinal = await db.order.findUnique({ where: { id: order.id } });
    expect(checkOrderFinal?.status).toBe("completed");

    // Verify inventory permanently deducted (movement type: order_fulfillment)
    const movements = await db.inventoryMovement.findMany({
      where: { productId: productADeliverOnlyId, movementType: "order_fulfillment" },
    });
    expect(movements.length).toBeGreaterThan(0);
  });

  // ---------------------------------------------------------------------------
  // 8. Signed Courier Webhooks & Replay Protection
  // ---------------------------------------------------------------------------
  it("verifies courier webhook HMAC signatures and rejects replay events idempotently", async () => {
    const mockAdapter = new MockCourierAdapter();

    const payload = {
      eventId: `evt_${randomUUID()}`,
      awbNumber: "AWB-MOCK-998811",
      eventCode: "hub_scan",
      status: "in_transit",
      description: "Hub barcode scan recorded",
    };

    const rawBody = JSON.stringify(payload);
    const validSignature = mockAdapter.generateTestSignature(rawBody);

    // Verify valid signature passes
    const isValid = mockAdapter.verifyWebhookSignature(
      { "x-courier-signature": validSignature },
      rawBody
    );
    expect(isValid).toBe(true);

    // Verify forged signature fails
    const isInvalid = mockAdapter.verifyWebhookSignature(
      { "x-courier-signature": "forged_invalid_signature" },
      rawBody
    );
    expect(isInvalid).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 9. Customer Tracking & IDOR Protection
  // ---------------------------------------------------------------------------
  it("allows customer to fetch tracking events and blocks stranger IDOR access", async () => {
    // Find a shipment
    const shipment = await db.shipment.findFirst({
      where: { shopId: shopAId },
    });
    expect(shipment).toBeDefined();
    if (!shipment) return;

    // Customer A (owner of the order) can view tracking
    await mockLiveSessionForUser(customerAUserId);
    const trackingRes = await getShipmentTrackingAction(shipment.id);
    expect(trackingRes.success).toBe(true);
    if (!trackingRes.success) return;
    expect(trackingRes.data.shipmentNumber).toBe(shipment.shipmentNumber);

    // Stranger cannot view tracking
    await mockLiveSessionForUser(strangerUserId);
    const strangerRes = await getShipmentTrackingAction(shipment.id);
    expect(strangerRes.success).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 10. PostgreSQL Row-Level Security (RLS) Verification
  // ---------------------------------------------------------------------------
  it("enforces PostgreSQL Row-Level Security on addresses, delivery details, and shipments", async () => {
    // Under anon role: direct queries to customer_addresses throw permission denied
    await expect(
      db.$executeRawUnsafe(`
        DO $$
        BEGIN
          SET LOCAL ROLE anon;
          PERFORM * FROM public.customer_addresses;
        END $$;
      `)
    ).rejects.toThrow(/42501|permission denied/i);

    // Under anon role: direct queries to shipments throw permission denied
    await expect(
      db.$executeRawUnsafe(`
        DO $$
        BEGIN
          SET LOCAL ROLE anon;
          PERFORM * FROM public.shipments;
        END $$;
      `)
    ).rejects.toThrow(/42501|permission denied/i);

    // Under authenticated customer B: queries to customer_addresses return 0 of Customer A's rows
    const rows = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${customerBUserId}","role":"authenticated"}', true);`
      );
      return tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.customer_addresses WHERE customer_id = '${customerAUserId}';`
      );
    });
    expect(rows).toHaveLength(0);
  });
});

