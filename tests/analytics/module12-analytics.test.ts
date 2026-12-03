import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";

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
  calculateDateRange,
  computeMetricWithComparison,
} from "@/lib/analytics/dates";
import {
  trackAnalyticsEvent,
} from "@/lib/analytics/events";
import {
  sanitizeCsvCell,
  buildCsvString,
} from "@/lib/analytics/export";
import {
  getJewellerAnalyticsAction,
  getAdminAnalyticsAction,
  exportAnalyticsCsvAction,
  recordAnalyticsEventAction,
} from "@/actions/analytics";
import type { ActionSuccess, ActionFailure } from "@/lib/types/action-response";

describe("MODULE 12: Analytics & Business Intelligence Test Suite", () => {
  let shopAId: string;
  let shopBId: string;
  let ownerAId: string;
  let ownerBId: string;
  let customerId: string;
  let adminId: string;
  let categoryId: string;

  let productA1Id: string;
  let productA2Id: string;
  let productB1Id: string;

  async function seedUser(id: string, name: string, email: string) {
    await db.$executeRawUnsafe(`
      INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
      VALUES ('${id}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '${email}', 'hashed', now(), now(), now())
      ON CONFLICT (id) DO NOTHING;
    `);
    await db.profile.upsert({
      where: { id },
      update: { displayName: name, email, accountStatus: "active" },
      create: { id, displayName: name, email, accountStatus: "active" },
    });
  }

  function mockSession(
    user: { id: string; email: string },
    shopMemberships: any[] = [],
    platformRoles: string[] = []
  ): AppSession {
    return {
      user: {
        id: user.id,
        email: user.email,
        phone: undefined,
      },
      profile: {
        id: user.id,
        displayName: user.email.split("@")[0],
        email: user.email,
        avatarPath: null,
        phone: null,
        accountStatus: "active",
      },
      shopMemberships: shopMemberships.map((m) => ({
        id: randomUUID(),
        userId: user.id,
        status: "active",
        ...m,
      })),
      platformRoles,
    };
  }

  beforeAll(async () => {
    ownerAId = randomUUID();
    ownerBId = randomUUID();
    customerId = randomUUID();
    adminId = randomUUID();
    shopAId = randomUUID();
    shopBId = randomUUID();

    // 1. Seed users with auth.users foreign key support
    await seedUser(ownerAId, "Owner Alpha", `ownera.${Date.now()}@example.com`);
    await seedUser(ownerBId, "Owner Beta", `ownerb.${Date.now()}@example.com`);
    await seedUser(customerId, "Customer Tester", `customer.${Date.now()}@example.com`);
    await seedUser(adminId, "Platform SuperAdmin", `admin.${Date.now()}@example.com`);

    // 2. Assign Platform Admin role
    await db.platformRoleAssignment.create({
      data: {
        userId: adminId,
        roleCode: "super_admin",
      },
    });

    // 3. Create Shops
    await db.shop.createMany({
      data: [
        {
          id: shopAId,
          slug: `shop-a-${Date.now()}`,
          displayName: "Showroom Alpha",
          verificationStatus: "verified",
          sellingStatus: "active",
        },
        {
          id: shopBId,
          slug: `shop-b-${Date.now()}`,
          displayName: "Showroom Beta",
          verificationStatus: "verified",
          sellingStatus: "active",
        },
      ],
    });

    // 4. Shop Memberships
    await db.shopMembership.createMany({
      data: [
        { shopId: shopAId, userId: ownerAId, role: "owner", status: "active" },
        { shopId: shopBId, userId: ownerBId, role: "owner", status: "active" },
      ],
    });

    // 5. Category
    const cat = await db.category.create({
      data: {
        name: `Analytics Category ${Date.now()}`,
        slug: `analytics-cat-${Date.now()}`,
        isActive: true,
      },
    });
    categoryId = cat.id;

    // 6. Products for Shop A
    productA1Id = randomUUID();
    productA2Id = randomUUID();
    await db.product.createMany({
      data: [
        {
          id: productA1Id,
          shopId: shopAId,
          categoryId,
          title: "Gold Necklace Alpha",
          sku: "GNA-001",
          status: "active",
        },
        {
          id: productA2Id,
          shopId: shopAId,
          categoryId,
          title: "Gold Ring Alpha",
          sku: "GRA-002",
          status: "active",
        },
      ],
    });

    // Inventory for Shop A Products
    await db.productInventory.createMany({
      data: [
        {
          shopId: shopAId,
          productId: productA1Id,
          quantityOnHand: 10,
          quantityReserved: 2,
          lowStockThreshold: 3,
        },
        {
          shopId: shopAId,
          productId: productA2Id,
          quantityOnHand: 1,
          quantityReserved: 0,
          lowStockThreshold: 2, // Low stock!
        },
      ],
    });

    // 7. Product for Shop B
    productB1Id = randomUUID();
    await db.product.create({
      data: {
        id: productB1Id,
        shopId: shopBId,
        categoryId,
        title: "Diamond Stud Beta",
        sku: "DSB-001",
        status: "active",
      },
    });

    // 8. Order for Shop A
    const orderA = await db.order.create({
      data: {
        shopId: shopAId,
        customerId,
        orderNumber: `ORD-A-${Date.now()}`,
        status: "payment_confirmed",
        paymentStatus: "paid",
        totalAmount: 50000,
        subtotalAmount: 50000,
        customerName: "Customer Tester",
        customerEmail: "cust@example.com",
        customerPhone: "9876543210",
        collectionPassCode: `PASS-${Date.now()}`,
      },
    });

    await db.orderItem.create({
      data: {
        orderId: orderA.id,
        shopId: shopAId,
        productId: productA1Id,
        productName: "Gold Necklace Alpha",
        unitPrice: 50000,
        quantity: 1,
        totalPrice: 50000,
      },
    });

    // Captured Payment for Shop A Order
    await db.payment.create({
      data: {
        orderId: orderA.id,
        shopId: shopAId,
        customerId,
        amount: 50000,
        status: "captured",
        provider: "mock_gateway",
        paymentReference: `PAY-REF-${Date.now()}`,
      },
    });

    // 9. Enquiry for Shop A
    await db.enquiry.create({
      data: {
        referenceNumber: `ENQ-A-${Date.now()}`,
        shopId: shopAId,
        productId: productA1Id,
        customerId,
        customerName: "Customer Tester",
        customerEmail: "cust@example.com",
        message: "Is this hallmarked 22kt?",
        status: "responded",
        lastRespondedAt: new Date(),
      },
    });

    // 10. Prospective Analytics Event
    await trackAnalyticsEvent({
      eventName: "product_view",
      shopId: shopAId,
      productId: productA1Id,
      categoryId,
      userId: customerId,
    });
  });

  afterAll(async () => {
    // Cleanup created records
    try {
      if (shopAId || shopBId) {
        await db.analyticsEvent.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
        await db.payment.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
        await db.orderItem.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
        await db.order.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
        await db.enquiry.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
        await db.productInventory.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
        await db.product.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
        await db.shopMembership.deleteMany({ where: { shopId: { in: [shopAId, shopBId] } } });
        await db.shop.deleteMany({ where: { id: { in: [shopAId, shopBId] } } });
      }
      if (categoryId) {
        await db.category.delete({ where: { id: categoryId } }).catch(() => {});
      }
      if (adminId) {
        await db.platformRoleAssignment.deleteMany({ where: { userId: adminId } });
      }
      const userIds = [ownerAId, ownerBId, customerId, adminId].filter(Boolean);
      if (userIds.length > 0) {
        await db.profile.deleteMany({ where: { id: { in: userIds } } });
        await db.$executeRawUnsafe(`DELETE FROM auth.users WHERE id IN ('${userIds.join("','")}');`).catch(() => {});
      }
    } catch {
      // Best-effort cleanup
    }
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // 1. DATE CALCULATION & COMPARISON ENGINE
  // ---------------------------------------------------------------------------
  describe("Date Range & Comparison Calculations", () => {
    it("should correctly compute standard preset date ranges and equivalent previous period", () => {
      const range = calculateDateRange("last_30_days");
      expect(range.start).toBeInstanceOf(Date);
      expect(range.end).toBeInstanceOf(Date);
      expect(range.previousStart).toBeInstanceOf(Date);
      expect(range.previousEnd).toBeInstanceOf(Date);

      const currentDuration = range.end.getTime() - range.start.getTime();
      const previousDuration = range.previousEnd.getTime() - range.previousStart.getTime();

      // Duration of previous period must exactly match current period
      expect(Math.abs(currentDuration - previousDuration)).toBeLessThanOrEqual(1000);
      expect(range.previousEnd.getTime()).toBeLessThan(range.start.getTime());
    });

    it("should compute delta and percentage change correctly", () => {
      const metric = computeMetricWithComparison(150, 100);
      expect(metric.current).toBe(150);
      expect(metric.previous).toBe(100);
      expect(metric.delta).toBe(50);
      expect(metric.deltaPercentage).toBe(50.0);

      // Previous 0, Current > 0 -> 100%
      const newMetric = computeMetricWithComparison(50, 0);
      expect(newMetric.deltaPercentage).toBe(100.0);

      // Decreasing metric
      const lowerMetric = computeMetricWithComparison(60, 100);
      expect(lowerMetric.delta).toBe(-40);
      expect(lowerMetric.deltaPercentage).toBe(-40.0);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. PROSPECTIVE EVENT TRACKING
  // ---------------------------------------------------------------------------
  describe("Prospective Event Tracking", () => {
    it("should persist tracking events and auto-resolve shopId from product", async () => {
      const success = await trackAnalyticsEvent({
        eventName: "product_compare",
        productId: productA1Id,
        userId: customerId,
      });

      expect(success).toBe(true);

      const event = await db.analyticsEvent.findFirst({
        where: { eventName: "product_compare", productId: productA1Id },
      });
      expect(event).not.toBeNull();
      expect(event?.shopId).toBe(shopAId);
    });

    it("should accept event recording action with non-blocking success response", async () => {
      const res = await recordAnalyticsEventAction({
        eventName: "wishlist_add",
        shopId: shopAId,
        productId: productA2Id,
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.success).toBe(true);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 3. TENANT ISOLATION BOUNDARY ENFORCEMENT
  // ---------------------------------------------------------------------------
  describe("Tenant Isolation Boundary Enforcement", () => {
    it("should strictly reject Shop B member trying to access Shop A analytics", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession({ id: ownerBId, email: "ownerb@example.com" }, [{ shopId: shopBId, role: "owner" }])
      );

      const res = await getJewellerAnalyticsAction({ shopId: shopAId });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe("CROSS_TENANT_VIOLATION");
      }
    });

    it("should strictly reject unauthenticated user accessing jeweller analytics", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(null);

      const res = await getJewellerAnalyticsAction({ shopId: shopAId });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe("UNAUTHORIZED");
      }
    });

    it("should allow Shop A owner to access Shop A analytics with zero cross-tenant contamination", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession({ id: ownerAId, email: "ownera@example.com" }, [{ shopId: shopAId, role: "owner" }])
      );

      const res = await getJewellerAnalyticsAction({ shopId: shopAId, period: "last_30_days" });
      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Expected success");

      expect(res.data.shopId).toBe(shopAId);

      // Verify metrics belong exclusively to Shop A
      expect(res.data.metrics.activeProducts.current).toBe(2);
      expect(res.data.metrics.grossOrderValue.current).toBe(50000);
      expect(res.data.metrics.verifiedPaymentCollections.current).toBe(50000);
      expect(res.data.metrics.totalOrders.current).toBe(1);

      // Products list contains only Shop A items
      const productIds = res.data.topProducts.map((p) => p.id);
      expect(productIds).toContain(productA1Id);
      expect(productIds).toContain(productA2Id);
      expect(productIds).not.toContain(productB1Id);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. INVENTORY HEALTH & CONVERSION METRICS
  // ---------------------------------------------------------------------------
  describe("Inventory Health & Engagement Conversion Metrics", () => {
    it("should calculate low stock alerts and inventory health accurately", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession({ id: ownerAId, email: "ownera@example.com" }, [{ shopId: shopAId, role: "owner" }])
      );

      const res = await getJewellerAnalyticsAction({ shopId: shopAId });
      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Expected success");

      const inventory = res.data.inventory;
      expect(inventory.totalTrackedSkus).toBe(2);
      expect(inventory.unitsOnHand).toBe(11);
      expect(inventory.unitsReserved).toBe(2);
      expect(inventory.unitsAvailable).toBe(9);
      expect(inventory.lowStockItemsCount).toBe(1); // productA2 has 1 available <= threshold 2
    });

    it("should calculate customer engagement response rate accurately", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession({ id: ownerAId, email: "ownera@example.com" }, [{ shopId: shopAId, role: "owner" }])
      );

      const res = await getJewellerAnalyticsAction({ shopId: shopAId });
      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Expected success");

      const engagement = res.data.engagement;
      expect(engagement.totalEnquiries).toBeGreaterThanOrEqual(1);
      expect(engagement.respondedEnquiries).toBeGreaterThanOrEqual(1);
      expect(engagement.responseRatePercentage).toBeGreaterThan(0);
    });
  });

  // ---------------------------------------------------------------------------
  // 5. PLATFORM ADMIN RBAC & AGGREGATIONS
  // ---------------------------------------------------------------------------
  describe("Platform Admin Analytics RBAC & Aggregations", () => {
    it("should reject regular customer attempting to access admin analytics", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession({ id: customerId, email: "cust@example.com" }, [])
      );

      const res = await getAdminAnalyticsAction();
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe("FORBIDDEN");
      }
    });

    it("should allow platform admin to view cross-tenant platform intelligence", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession({ id: adminId, email: "admin@example.com" }, [], ["super_admin"])
      );

      const res = await getAdminAnalyticsAction({ period: "last_30_days" });
      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Expected success");

      const adminData = res.data;
      expect(adminData.metrics.totalJewellers.current).toBeGreaterThanOrEqual(2);
      expect(adminData.metrics.totalProducts.current).toBeGreaterThanOrEqual(3);
      expect(adminData.metrics.grossMarketplaceOrderValue.current).toBeGreaterThanOrEqual(50000);
      expect(adminData.metrics.verifiedPaymentCollections.current).toBeGreaterThanOrEqual(50000);

      // Jeweller leaderboard contains both shops
      const leaderboardShops = adminData.jewellerLeaderboard.map((j) => j.id);
      expect(leaderboardShops).toContain(shopAId);
      expect(leaderboardShops).toContain(shopBId);
    });
  });

  // ---------------------------------------------------------------------------
  // 6. CSV EXPORT & FORMULA INJECTION MITIGATION
  // ---------------------------------------------------------------------------
  describe("CSV Export Security & Formula Injection Mitigation", () => {
    it("should neutralize formula injection characters (=, +, -, @)", () => {
      // Vulnerable formulas
      const maliciousFormula1 = "=SUM(A1:A10)";
      const maliciousFormula2 = "+cmd|' /C calc'!A0";
      const maliciousFormula3 = "-1+1";
      const maliciousFormula4 = "@HYPERLINK('http://attacker.com')";

      expect(sanitizeCsvCell(maliciousFormula1)).toBe("'=SUM(A1:A10)");
      expect(sanitizeCsvCell(maliciousFormula2)).toBe("'+cmd|' /C calc'!A0");
      expect(sanitizeCsvCell(maliciousFormula3)).toBe("'-1+1");
      expect(sanitizeCsvCell(maliciousFormula4)).toBe("'@HYPERLINK('http://attacker.com')");

      // Normal safe strings
      expect(sanitizeCsvCell("Gold Bangle 22kt")).toBe("Gold Bangle 22kt");
      expect(sanitizeCsvCell(50000)).toBe("50000");
    });

    it("should escape quotes and commas properly according to RFC 4180", () => {
      const cellWithComma = "Necklace, 22kt Gold";
      const cellWithQuotes = 'Necklace "Royal" Collection';

      expect(sanitizeCsvCell(cellWithComma)).toBe('"Necklace, 22kt Gold"');
      expect(sanitizeCsvCell(cellWithQuotes)).toBe('"Necklace ""Royal"" Collection"');
    });

    it("should export products performance CSV with tenant boundaries enforced", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession({ id: ownerAId, email: "ownera@example.com" }, [{ shopId: shopAId, role: "owner" }])
      );

      const res = await exportAnalyticsCsvAction({
        scope: "shop",
        shopId: shopAId,
        reportType: "products_performance",
      });

      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Expected success");

      expect(res.data.fileName).toContain("aurivon-products-performance");
      expect(res.data.rowCount).toBe(2); // Only Shop A's 2 products
      expect(res.data.csvContent).toContain("Gold Necklace Alpha");
      expect(res.data.csvContent).toContain("Gold Ring Alpha");
      expect(res.data.csvContent).not.toContain("Diamond Stud Beta");
    });

    it("should export platform summary CSV for authorized admin", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession({ id: adminId, email: "admin@example.com" }, [], ["super_admin"])
      );

      const res = await exportAnalyticsCsvAction({
        scope: "admin",
        reportType: "platform_summary",
      });

      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Expected success");

      expect(res.data.fileName).toContain("aurivon-platform-summary");
      expect(res.data.csvContent).toContain("Total Platform Users");
      expect(res.data.csvContent).toContain("Gross Marketplace Order Value");
    });
  });
});
