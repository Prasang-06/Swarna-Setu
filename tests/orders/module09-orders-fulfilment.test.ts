import { randomUUID, createHmac } from "node:crypto";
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
import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import {
  checkoutProductAction,
  convertQuotationToOrderAction,
  listCustomerOrdersAction,
  getCustomerOrderDetailAction,
  listSellerOrdersAction,
  getSellerOrderDetailAction,
  updateSellerOrderStatusAction,
  completeOrderCollectionAction,
  requestOrderCancellationAction,
  openOrderDisputeAction,
  listAdminOrdersAction,
  getAdminOrderDetailAction,
  reviewOrderCancellationRequestAction,
  resolveOrderDisputeAction,
  adminOverrideOrderStatusAction,
} from "@/actions/orders";
import {
  processPaymentWebhook,
  createPaymentIntent,
  generateTestWebhookSignature,
} from "@/lib/payments/service";
import { validateOrderStateTransition } from "@/lib/orders/state-machine";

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

describe("Module 09: Orders, Payments & Fulfilment Architecture E2E & RLS Suite", () => {
  const runId = randomUUID().slice(0, 8);

  // Users
  const adminUserId = randomUUID();
  const sellerAUserId = randomUUID();
  const sellerBUserId = randomUUID();
  const customerAUserId = randomUUID();
  const customerBUserId = randomUUID();
  const strangerUserId = randomUUID();

  // Entities
  let shopAId = "";
  let shopBId = "";
  let branchAId = "";
  let branchBId = "";
  let productA1Id = ""; // Tracked inventory (initially 2 on hand)
  let productA2Id = ""; // Tracked inventory (1 on hand, for concurrent test)
  let priceSnapshotA1Id = "";
  let quoteAId = "";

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
    await seedUser(adminUserId, `Platform Admin ${runId}`, `m09-admin-${runId}@aurivon.test`);
    await seedUser(sellerAUserId, `Jeweller A ${runId}`, `m09-sellera-${runId}@aurivon.test`);
    await seedUser(sellerBUserId, `Jeweller B ${runId}`, `m09-sellerb-${runId}@aurivon.test`);
    await seedUser(customerAUserId, `Customer A ${runId}`, `m09-custa-${runId}@aurivon.test`, "+919800000001");
    await seedUser(customerBUserId, `Customer B ${runId}`, `m09-custb-${runId}@aurivon.test`, "+919800000002");
    await seedUser(strangerUserId, `Stranger ${runId}`, `m09-stranger-${runId}@aurivon.test`);

    // Assign super_admin platform role to adminUserId
    await db.platformRoleAssignment.create({
      data: {
        userId: adminUserId,
        roleCode: "super_admin",
      },
    });

    // Create Showroom A
    const shopA = await db.shop.create({
      data: {
        slug: `m09-shop-a-${runId}`,
        displayName: `Aurivon Gold Gallery A ${runId}`,
        legalName: `Aurivon Gallery A Pvt Ltd`,
        locality: "Sitabuldi",
        contactEmail: `shopa-${runId}@aurivon.test`,
        verificationStatus: "verified",
        sellingStatus: "active",
      },
    });
    shopAId = shopA.id;

    await db.shopMembership.create({
      data: {
        shopId: shopAId,
        userId: sellerAUserId,
        role: "owner",
        status: "active",
      },
    });

    const branchA = await db.shopBranch.create({
      data: {
        shopId: shopAId,
        name: "Sitabuldi Collection Counter",
        address: "123 High Street, Sitabuldi",
        locality: "Sitabuldi",
        city: "Nagpur",
        state: "Maharashtra",
        pincode: "440012",
        isPrimary: true,
        status: "active",
      },
    });
    branchAId = branchA.id;

    // Create Showroom B
    const shopB = await db.shop.create({
      data: {
        slug: `m09-shop-b-${runId}`,
        displayName: `Aurivon Diamonds B ${runId}`,
        legalName: `Aurivon Diamonds B LLP`,
        locality: "Dharampeth",
        contactEmail: `shopb-${runId}@aurivon.test`,
        verificationStatus: "verified",
        sellingStatus: "active",
      },
    });
    shopBId = shopB.id;

    await db.shopMembership.create({
      data: {
        shopId: shopBId,
        userId: sellerBUserId,
        role: "owner",
        status: "active",
      },
    });

    const branchB = await db.shopBranch.create({
      data: {
        shopId: shopBId,
        name: "Dharampeth Boutique Counter",
        address: "45 West Park, Dharampeth",
        locality: "Dharampeth",
        city: "Nagpur",
        state: "Maharashtra",
        pincode: "440010",
        isPrimary: true,
        status: "active",
      },
    });
    branchBId = branchB.id;

    // Create Product A1 (2 units in stock)
    const productA1 = await db.product.create({
      data: {
        shopId: shopAId,
        title: `22KT Traditional Kada ${runId}`,
        slug: `m09-kada-${runId}`,
        sku: `KADA-${runId.toUpperCase()}`,
        status: "active",
        availabilityStatus: "in_stock",
        stockMode: "standard",
        trackInventory: true,
        grossWeight: 25.0,
        netWeight: 24.5,
        attributes: {
          metalType: "gold",
          purityCode: "22KT",
        },
      },
    });
    productA1Id = productA1.id;

    await db.productInventory.create({
      data: {
        shopId: shopAId,
        productId: productA1Id,
        quantityOnHand: 2,
        quantityReserved: 0,
      },
    });

    const profA1 = await db.productPricingProfile.create({
      data: {
        productId: productA1Id,
        shopId: shopAId,
        pricingMode: "manual_fixed",
        metalType: "gold",
        purityCode: "22KT",
        currency: "INR",
        manualSellingPrice: 150000,
      },
    });

    const snapA1 = await db.productPriceSnapshot.create({
      data: {
        productId: productA1Id,
        shopId: shopAId,
        pricingProfileId: profA1.id,
        pricingMode: "manual_fixed",
        currency: "INR",
        estimatedTotal: 150000,
        manualSellingPrice: 150000,
        isCurrent: true,
        breakdownJson: {
          metalValue: 140000,
          makingCharges: 10000,
          tax: 4500,
        },
      },
    });
    priceSnapshotA1Id = snapA1.id;

    // Create Product A2 (1 unit in stock, for concurrent test)
    const productA2 = await db.product.create({
      data: {
        shopId: shopAId,
        title: `22KT Bridal Choker ${runId}`,
        slug: `m09-choker-${runId}`,
        sku: `CHOKER-${runId.toUpperCase()}`,
        status: "active",
        availabilityStatus: "in_stock",
        stockMode: "standard",
        trackInventory: true,
        grossWeight: 45.0,
        netWeight: 44.0,
        attributes: {
          metalType: "gold",
          purityCode: "22KT",
        },
      },
    });
    productA2Id = productA2.id;

    await db.productInventory.create({
      data: {
        shopId: shopAId,
        productId: productA2Id,
        quantityOnHand: 1,
        quantityReserved: 0,
      },
    });

    const profA2 = await db.productPricingProfile.create({
      data: {
        productId: productA2Id,
        shopId: shopAId,
        pricingMode: "manual_fixed",
        metalType: "gold",
        purityCode: "22KT",
        currency: "INR",
        manualSellingPrice: 280000,
      },
    });

    await db.productPriceSnapshot.create({
      data: {
        productId: productA2Id,
        shopId: shopAId,
        pricingProfileId: profA2.id,
        pricingMode: "manual_fixed",
        currency: "INR",
        estimatedTotal: 280000,
        manualSellingPrice: 280000,
        isCurrent: true,
        breakdownJson: {
          metalValue: 260000,
          makingCharges: 20000,
          tax: 8400,
        },
      },
    });

    // Create an Enquiry and an Accepted Quotation for customer A from shop A
    const enquiryA = await db.enquiry.create({
      data: {
        referenceNumber: `ENQ-M09-${runId.toUpperCase()}`,
        shopId: shopAId,
        customerId: customerAUserId,
        customerName: `Customer A ${runId}`,
        customerEmail: `m09-custa-${runId}@aurivon.test`,
        productId: productA1Id,
        status: "quoted",
        message: "Need quote for bespoke traditional kada.",
      },
    });

    const quoteA = await db.quotation.create({
      data: {
        quotationGroupId: randomUUID(),
        quotationNumber: `QUO-M09-${runId.toUpperCase()}`,
        versionNumber: 1,
        enquiryId: enquiryA.id,
        shopId: shopAId,
        productId: productA1Id,
        customerId: customerAUserId,
        status: "accepted",
        pricingMode: "custom_quote",
        priceSnapshotId: snapA1.id,
        calculatedTotal: 195000,
        adjustedTotal: 195000,
        validityHours: 168,
        issuedAt: new Date(),
        validUntil: new Date(Date.now() + 7 * 86400000), // Valid for 7 days
      },
    });
    quoteAId = quoteA.id;
  });

  afterAll(async () => {
    // Entities use isolated runId, skip deleting immutable ledger tables
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ===========================================================================
  // TEST 1: Direct Product Checkout & Inventory Reservation
  // ===========================================================================
  it("executes customer checkout with atomic inventory reservation and idempotency", async () => {
    await mockLiveSessionForUser(customerAUserId);

    const idempotencyKey = `idem-${randomUUID()}`;

    // First checkout call
    const res1 = await checkoutProductAction({
      productId: productA1Id,
      quantity: 1,
      branchId: branchAId,
      customerNotes: "Please keep hallmarked certificate ready.",
      idempotencyKey,
    });

    expect(res1.success).toBe(true);
    expect((res1 as any).data).toBeDefined();

    const order = (res1 as any).data!;
    expect(order.shopId).toBe(shopAId);
    expect(order.customerId).toBe(customerAUserId);
    expect(order.status).toBe("pending_payment");
    expect(order.paymentStatus).toBe("unpaid");
    expect(order.branchId).toBe(branchAId);
    expect(order.collectionPassCode).toMatch(/^CLP-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(order.items.length).toBe(1);
    expect(order.items[0].productId).toBe(productA1Id);
    expect(order.items[0].unitPrice).toBe(150000);
    expect(order.totalAmount).toBe(150000);

    // Verify product_inventory reservation increment
    const inv = await db.productInventory.findFirst({
      where: { productId: productA1Id },
    });
    expect(inv?.quantityOnHand).toBe(2);
    expect(inv?.quantityReserved).toBe(1);

    // Verify inventory_movements record
    const movement = await db.inventoryMovement.findFirst({
      where: { productId: productA1Id, movementType: "order_reservation" },
      orderBy: { createdAt: "desc" },
    });
    expect(movement).toBeDefined();
    expect(movement?.reservedDelta).toBe(1);

    // Idempotency: Second checkout with identical key returns same order without reserving stock twice
    const res2 = await checkoutProductAction({
      productId: productA1Id,
      quantity: 1,
      branchId: branchAId,
      idempotencyKey,
    });
    expect(res2.success).toBe(true);
    expect((res2 as any).data?.id).toBe(order.id);

    // Inventory reserved should STILL be 1, not 2
    const invAfter = await db.productInventory.findFirst({
      where: { productId: productA1Id },
    });
    expect(invAfter?.quantityReserved).toBe(1);
  });

  // ===========================================================================
  // TEST 2: Concurrent Checkout / Overselling Prevention
  // ===========================================================================
  it("prevents overselling when available quantity is exhausted", async () => {
    // productA2 has 1 on hand, 0 reserved.
    // Customer A buys 1 unit -> succeeds.
    await mockLiveSessionForUser(customerAUserId);
    const resA = await checkoutProductAction({
      productId: productA2Id,
      quantity: 1,
      branchId: branchAId,
    });
    expect(resA.success).toBe(true);

    // Customer B attempts to buy 1 unit -> fails with insufficient inventory error
    await mockLiveSessionForUser(customerBUserId);
    const resB = await checkoutProductAction({
      productId: productA2Id,
      quantity: 1,
      branchId: branchAId,
    });

    expect(resB.success).toBe(false);
    const errText = typeof (resB as any).error === "string" ? (resB as any).error : (resB as any)?.error?.message || "";
    expect(errText).toMatch(/insufficient stock|out of stock/i);

    // Verify inventory state remains consistent
    const inv = await db.productInventory.findFirst({
      where: { productId: productA2Id },
    });
    expect(inv?.quantityOnHand).toBe(1);
    expect(inv?.quantityReserved).toBe(1);
  });

  // ===========================================================================
  // TEST 3: Quotation-to-Order Conversion & Duplicate Prevention
  // ===========================================================================
  it("converts accepted quotation into an order and prevents duplicate conversion", async () => {
    // Non-owner customer B cannot convert Customer A's quote
    await mockLiveSessionForUser(customerBUserId);
    const resUnauth = await convertQuotationToOrderAction({
      quotationId: quoteAId,
      branchId: branchAId,
    });
    expect(resUnauth.success).toBe(false);
    const errUnauth = typeof (resUnauth as any).error === "string" ? (resUnauth as any).error : (resUnauth as any)?.error?.message || "";
    expect(errUnauth).toMatch(/unauthorized|not found/i);

    // Customer A converts quote
    await mockLiveSessionForUser(customerAUserId);
    const resConvert = await convertQuotationToOrderAction({
      quotationId: quoteAId,
      branchId: branchAId,
      customerNotes: "Agreed custom quotation converted to showroom order.",
    });

    expect(resConvert.success).toBe(true);
    const order = (resConvert as any).data!;
    expect(order.quotationId).toBe(quoteAId);
    expect(order.totalAmount).toBe(195000);
    expect(order.status).toBe("pending_payment");
    expect(order.collectionPassCode).toBeDefined();

    // Verify quotation is marked as converted
    const quoteDb = await db.quotation.findUnique({
      where: { id: quoteAId },
    });
    expect(quoteDb?.convertedToOrderId).toBe(order.id);

    // Duplicate conversion attempt must fail
    const resDuplicate = await convertQuotationToOrderAction({
      quotationId: quoteAId,
      branchId: branchAId,
    });
    expect(resDuplicate.success).toBe(false);
    const errDup = typeof (resDuplicate as any).error === "string" ? (resDuplicate as any).error : (resDuplicate as any)?.error?.message || "";
    expect(errDup).toMatch(/already been converted/i);
  });

  // ===========================================================================
  // TEST 4: Provider-Agnostic Payment & Signed Webhook Verification
  // ===========================================================================
  it("verifies HMAC SHA-256 webhook signatures, transitions payment, and rejects duplicate webhooks", async () => {
    await mockLiveSessionForUser(customerAUserId);

    // Create an order to pay
    const resOrder = await checkoutProductAction({
      productId: productA1Id,
      quantity: 1,
      branchId: branchAId,
    });
    expect(resOrder.success).toBe(true);
    const order = (resOrder as any).data!;

    // Create Payment Intent
    const intentRes = await createPaymentIntent({
      orderId: order.id,
      shopId: order.shopId,
      customerId: order.customerId,
      amount: order.totalAmount,
      provider: "mock_gateway",
    });
    expect(intentRes.paymentId).toBeDefined();
    expect(intentRes.amount).toBe(order.totalAmount);

    const paymentId = intentRes.paymentId!;
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || "aurivon-dev-webhook-secret-key-12345";
    const eventId = `evt-${randomUUID()}`;
    const payload = JSON.stringify({
      event: "payment.captured",
      eventId,
      paymentId,
      gatewayReference: `gw-ref-${randomUUID().slice(0, 8)}`,
      amount: order.totalAmount,
      currency: "INR",
      status: "captured",
    });

    // 1. Invalid signature should fail
    const badSigResult = await processPaymentWebhook({
      provider: "mock_gateway",
      eventId,
      eventType: "payment.captured",
      payload: JSON.parse(payload),
      rawBody: payload,
      signatureHeader: "invalidsignature00000000000000000000000000000000000000000000000000",
    });
    expect(badSigResult.success).toBe(false);
    expect(badSigResult.message).toMatch(/signature/i);

    // 2. Valid signature succeeds
    const validSignature = generateTestWebhookSignature(payload);
    const goodSigResult = await processPaymentWebhook({
      provider: "mock_gateway",
      eventId,
      eventType: "payment.captured",
      payload: JSON.parse(payload),
      rawBody: payload,
      signatureHeader: validSignature,
    });
    expect(goodSigResult.success).toBe(true);

    // Verify order transitioned to payment_confirmed
    const updatedOrder = await db.order.findUnique({
      where: { id: order.id },
    });
    expect(updatedOrder?.status).toBe("payment_confirmed");
    expect(updatedOrder?.paymentStatus).toBe("paid");

    // 3. Duplicate webhook replay is deduplicated
    const duplicateResult = await processPaymentWebhook({
      provider: "mock_gateway",
      eventId,
      eventType: "payment.captured",
      payload: JSON.parse(payload),
      rawBody: payload,
      signatureHeader: validSignature,
    });
    expect(duplicateResult.success).toBe(true);
    expect(duplicateResult.duplicate).toBe(true);
  });

  // ===========================================================================
  // TEST 5: Order State Machine & Strict Role-Based Progression
  // ===========================================================================
  it("enforces order lifecycle state machine and blocks illegal transitions", async () => {
    // Pure function state machine test
    // Valid transitions
    expect(() => validateOrderStateTransition("pending_payment", "payment_confirmed", "payment_system")).not.toThrow();
    expect(() => validateOrderStateTransition("payment_confirmed", "seller_accepted", "seller")).not.toThrow();
    expect(() => validateOrderStateTransition("seller_accepted", "processing", "seller")).not.toThrow();
    expect(() => validateOrderStateTransition("processing", "ready_for_collection", "seller")).not.toThrow();
    expect(() => validateOrderStateTransition("ready_for_collection", "completed", "seller")).not.toThrow();

    // Illegal skips & backward jumps
    expect(() => validateOrderStateTransition("pending_payment", "completed", "seller")).toThrow();
    expect(() => validateOrderStateTransition("processing", "pending_payment", "seller")).toThrow();
    expect(() => validateOrderStateTransition("completed", "cancelled", "platform_admin")).toThrow();

    // Role restrictions: Customer cannot mark order as ready_for_collection
    expect(() => validateOrderStateTransition("processing", "ready_for_collection", "customer")).toThrow();

    // Database action progression:
    // Create an order in payment_confirmed
    const testOrder = await db.order.create({
      data: {
        orderGroupId: randomUUID(),
        orderNumber: `ORD-SM-${randomUUID().slice(0, 6).toUpperCase()}`,
        shopId: shopAId,
        customerId: customerAUserId,
        branchId: branchAId,
        customerName: `Customer A ${runId}`,
        customerEmail: `m09-custa-${runId}@aurivon.test`,
        customerPhone: "+919800000001",
        collectionPassCode: `CLP-${randomUUID().slice(0, 4).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`,
        status: "payment_confirmed",
        paymentStatus: "paid",
        subtotalAmount: 100000,
        taxAmount: 3000,
        totalAmount: 103000,
      },
    });

    // Seller A progresses status to seller_accepted
    await mockLiveSessionForUser(sellerAUserId);
    const resAccept = await updateSellerOrderStatusAction({
      orderId: testOrder.id,
      toStatus: "seller_accepted",
      reason: "Showroom artisan assigned to order.",
    });
    expect(resAccept.success).toBe(true);
    expect((resAccept as any).data?.status).toBe("seller_accepted");

    // Seller B (unauthorized tenant) attempts to progress Seller A's order -> blocked
    await mockLiveSessionForUser(sellerBUserId);
    const resBlocked = await updateSellerOrderStatusAction({
      orderId: testOrder.id,
      toStatus: "processing",
    });
    expect(resBlocked.success).toBe(false);
    const blockedErr = typeof (resBlocked as any).error === "string" ? (resBlocked as any).error : (resBlocked as any)?.error?.message || "";
    expect(blockedErr).toMatch(/not an authorized|unauthorized|not found|forbidden/i);

    // Seller A progresses to processing then ready_for_collection
    await mockLiveSessionForUser(sellerAUserId);
    const resProc = await updateSellerOrderStatusAction({
      orderId: testOrder.id,
      toStatus: "processing",
    });
    expect(resProc.success).toBe(true);

    const resReady = await updateSellerOrderStatusAction({
      orderId: testOrder.id,
      toStatus: "ready_for_collection",
    });
    expect(resReady.success).toBe(true);
  });

  // ===========================================================================
  // TEST 6: In-Store Collection Pass Verification & Permanent Stock Deduction
  // ===========================================================================
  it("verifies collection pass code and permanently deducts stock upon physical handover", async () => {
    // Create order in ready_for_collection with 1 item reserved
    const orderPassCode = `CLP-${randomUUID().slice(0, 4).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const handoverOrder = await db.order.create({
      data: {
        orderGroupId: randomUUID(),
        orderNumber: `ORD-HO-${randomUUID().slice(0, 6).toUpperCase()}`,
        shopId: shopAId,
        customerId: customerAUserId,
        customerName: `Customer A ${runId}`,
        customerEmail: `m09-custa-${runId}@aurivon.test`,
        customerPhone: "+919800000001",
        branchId: branchAId,
        collectionPassCode: orderPassCode,
        status: "ready_for_collection",
        paymentStatus: "paid",
        subtotalAmount: 50000,
        taxAmount: 1500,
        totalAmount: 51500,
        items: {
          create: {
            shopId: shopAId,
            productId: productA1Id,
            productName: "22KT Kada",
            quantity: 1,
            unitPrice: 50000,
            totalPrice: 50000,
            metalType: "gold",
            purityCode: "22KT",
            priceBreakdown: {},
          },
        },
      },
    });

    // Ensure inventory has quantity_reserved = 1, quantity_on_hand = 2
    await db.productInventory.updateMany({
      where: { productId: productA1Id },
      data: { quantityOnHand: 2, quantityReserved: 1 },
    });

    await mockLiveSessionForUser(sellerAUserId);

    // 1. Wrong pass code fails
    const badCodeRes = await completeOrderCollectionAction({
      orderId: handoverOrder.id,
      collectionPassCode: "CLP-0000-0000",
      notes: "Wrong code test",
    });
    expect(badCodeRes.success).toBe(false);
    const badCodeErr = typeof (badCodeRes as any).error === "string" ? (badCodeRes as any).error : (badCodeRes as any)?.error?.message || "";
    expect(badCodeErr).toMatch(/invalid.*collection pass code/i);

    // 2. Correct pass code completes handover
    const goodCodeRes = await completeOrderCollectionAction({
      orderId: handoverOrder.id,
      collectionPassCode: orderPassCode,
      notes: "Karatmeter test 91.6% confirmed; Hallmark stamp verified by customer.",
    });
    expect(goodCodeRes.success).toBe(true);
    expect((goodCodeRes as any).data?.status).toBe("completed");
    expect((goodCodeRes as any).data?.collectedAt).toBeDefined();

    // 3. Permanent stock deduction: onHand: 2 -> 1, reserved: 1 -> 0
    const invAfter = await db.productInventory.findFirst({
      where: { productId: productA1Id },
    });
    expect(invAfter?.quantityOnHand).toBe(1);
    expect(invAfter?.quantityReserved).toBe(0);

    // Verify order_fulfillment movement
    const movement = await db.inventoryMovement.findFirst({
      where: { productId: productA1Id, movementType: "order_fulfillment" },
      orderBy: { createdAt: "desc" },
    });
    expect(movement).toBeDefined();
    expect(movement?.reservedDelta).toBe(-1);
    expect(movement?.quantityDelta).toBe(-1);
  });

  // ===========================================================================
  // TEST 7: Customer Cancellation (Unpaid vs Paid) & Admin Review
  // ===========================================================================
  it("allows immediate cancellation of unpaid orders and manages paid cancellation requests", async () => {
    // 1. Immediate unpaid cancellation
    const unpaidOrder = await db.order.create({
      data: {
        orderGroupId: randomUUID(),
        orderNumber: `ORD-UNP-${randomUUID().slice(0, 6).toUpperCase()}`,
        shopId: shopAId,
        customerId: customerAUserId,
        customerName: `Customer A ${runId}`,
        customerEmail: `m09-custa-${runId}@aurivon.test`,
        customerPhone: "+919800000001",
        branchId: branchAId,
        collectionPassCode: `CLP-${randomUUID().slice(0, 4).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`,
        status: "pending_payment",
        paymentStatus: "unpaid",
        subtotalAmount: 20000,
        taxAmount: 600,
        totalAmount: 20600,
        items: {
          create: {
            shopId: shopAId,
            productId: productA1Id,
            productName: "22KT Kada",
            quantity: 1,
            unitPrice: 20000,
            totalPrice: 20000,
            priceBreakdown: {},
          },
        },
      },
    });

    await db.productInventory.updateMany({
      where: { productId: productA1Id },
      data: { quantityOnHand: 10, quantityReserved: 1 },
    });

    await mockLiveSessionForUser(customerAUserId);
    const cancelRes = await requestOrderCancellationAction({
      orderId: unpaidOrder.id,
      reason: "Changed mind before making payment.",
    });

    expect(cancelRes.success).toBe(true);
    expect((cancelRes as any).data?.immediateCancelled).toBe(true);

    const cancelledOrderDb = await db.order.findUnique({ where: { id: unpaidOrder.id } });
    expect(cancelledOrderDb?.status).toBe("cancelled");

    // 2. Paid order cancellation request
    const paidOrder = await db.order.create({
      data: {
        orderGroupId: randomUUID(),
        orderNumber: `ORD-PAID-${randomUUID().slice(0, 6).toUpperCase()}`,
        shopId: shopAId,
        customerId: customerAUserId,
        customerName: `Customer A ${runId}`,
        customerEmail: `m09-custa-${runId}@aurivon.test`,
        customerPhone: "+919800000001",
        branchId: branchAId,
        collectionPassCode: `CLP-${randomUUID().slice(0, 4).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`,
        status: "payment_confirmed",
        paymentStatus: "paid",
        subtotalAmount: 60000,
        taxAmount: 1800,
        totalAmount: 61800,
        items: {
          create: {
            shopId: shopAId,
            productId: productA1Id,
            productName: "22KT Kada",
            quantity: 1,
            unitPrice: 60000,
            totalPrice: 60000,
            priceBreakdown: {},
          },
        },
      },
    });

    await db.productInventory.updateMany({
      where: { productId: productA1Id },
      data: { quantityOnHand: 10, quantityReserved: 1 },
    });

    const paidCancelRes = await requestOrderCancellationAction({
      orderId: paidOrder.id,
      reason: "Urgent travel, cannot collect from Sitabuldi branch.",
    });

    expect(paidCancelRes.success).toBe(true);
    expect((paidCancelRes as any).data?.immediateCancelled).toBe(false);
    expect((paidCancelRes as any).data?.requestId).toBeDefined();

    const reqId = (paidCancelRes as any).data!.requestId!;

    // Admin reviews and approves cancellation request
    await mockLiveSessionForUser(adminUserId);
    const reviewRes = await reviewOrderCancellationRequestAction({
      requestId: reqId,
      decision: "approve",
      reviewNotes: "Approved under verified cancellation policy.",
    });

    expect(reviewRes.success).toBe(true);
    const postReviewOrder = await db.order.findUnique({ where: { id: paidOrder.id } });
    expect(postReviewOrder?.status).toBe("cancelled");
  });

  // ===========================================================================
  // TEST 8: Customer Dispute & Admin Resolution
  // ===========================================================================
  it("allows customer to open an order dispute and admin to resolve it", async () => {
    const disputeOrder = await db.order.create({
      data: {
        orderGroupId: randomUUID(),
        orderNumber: `ORD-DISP-${randomUUID().slice(0, 6).toUpperCase()}`,
        shopId: shopAId,
        customerId: customerAUserId,
        customerName: `Customer A ${runId}`,
        customerEmail: `m09-custa-${runId}@aurivon.test`,
        customerPhone: "+919800000001",
        branchId: branchAId,
        collectionPassCode: `CLP-${randomUUID().slice(0, 4).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`,
        status: "seller_accepted",
        paymentStatus: "paid",
        subtotalAmount: 80000,
        taxAmount: 2400,
        totalAmount: 82400,
      },
    });

    await mockLiveSessionForUser(customerAUserId);
    const disputeRes = await openOrderDisputeAction({
      orderId: disputeOrder.id,
      reason: "sizing_issue",
      description: "Requested bangle diameter was 2.4, showroom confirmed 2.6.",
    });

    expect(disputeRes.success).toBe(true);
    const dispute = (disputeRes as any).data!;
    expect(dispute.orderId).toBe(disputeOrder.id);
    expect(dispute.status).toBe("open");

    // Admin resolves dispute
    await mockLiveSessionForUser(adminUserId);
    const resolveRes = await resolveOrderDisputeAction({
      disputeId: dispute.id,
      resolutionNotes: "Showroom agreed to resize bangle to 2.4 without extra making charges.",
    });

    expect(resolveRes.success).toBe(true);
    const disputeDb = await db.orderDispute.findUnique({ where: { id: dispute.id } });
    expect(disputeDb?.status).toBe("resolved");
    expect(disputeDb?.resolutionNotes).toContain("resize bangle");
  });

  // ===========================================================================
  // TEST 9: Admin Cross-Showroom Governance & Emergency Status Override
  // ===========================================================================
  it("enforces platform administrators to inspect cross-showroom orders and execute emergency overrides", async () => {
    await mockLiveSessionForUser(adminUserId);

    // List platform-wide orders
    const listRes = await listAdminOrdersAction();
    expect(listRes.success).toBe(true);
    expect((listRes as any).data?.length).toBeGreaterThan(0);

    // Pick an order and execute emergency override
    const targetOrder = (listRes as any).data![0];
    const overrideRes = await adminOverrideOrderStatusAction({
      orderId: targetOrder.id,
      toStatus: "cancelled",
      reason: "Regulatory compliance audit hold.",
    });

    expect(overrideRes.success).toBe(true);
    expect((overrideRes as any).data?.status).toBe("cancelled");

    // Check status history entry records the override reason
    const history = await db.orderStatusHistory.findFirst({
      where: { orderId: targetOrder.id, toStatus: "cancelled" },
      orderBy: { createdAt: "desc" },
    });
    expect(history?.reason).toContain("Regulatory compliance audit hold");
  });

  // ===========================================================================
  // TEST 10: PostgreSQL Row Level Security (RLS) Policies
  // ===========================================================================
  it("enforces PostgreSQL Row-Level Security on orders, line items, and payments", async () => {
    // Under customerA RLS:
    const custAOrders = await runAsAuthenticatedRls(customerAUserId, async (tx) => {
      return tx.order.findMany();
    });
    // Customer A only sees orders where customerId = customerAUserId
    expect(custAOrders.length).toBeGreaterThan(0);
    expect(custAOrders.every((o) => o.customerId === customerAUserId)).toBe(true);

    // Under sellerA RLS:
    const sellerAOrders = await runAsAuthenticatedRls(sellerAUserId, async (tx) => {
      return tx.order.findMany();
    });
    // Seller A only sees orders where shopId = shopAId
    expect(sellerAOrders.length).toBeGreaterThan(0);
    expect(sellerAOrders.every((o) => o.shopId === shopAId)).toBe(true);

    // Under stranger RLS (no memberships, no orders):
    const strangerOrders = await runAsAuthenticatedRls(strangerUserId, async (tx) => {
      return tx.order.findMany();
    });
    expect(strangerOrders.length).toBe(0);

    const strangerItems = await runAsAuthenticatedRls(strangerUserId, async (tx) => {
      return tx.orderItem.findMany();
    });
    expect(strangerItems.length).toBe(0);

    const strangerPayments = await runAsAuthenticatedRls(strangerUserId, async (tx) => {
      return tx.payment.findMany();
    });
    expect(strangerPayments.length).toBe(0);
  });
});
