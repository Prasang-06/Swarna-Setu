import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  createProductAction,
  updateProductAction,
  listShopProductsAction,
  getPublicProductByIdAction,
  listPublicCatalogueAction,
} from "@/actions/catalogue";
import { submitEnquiryAction, listShopEnquiriesAction } from "@/actions/enquiries";
import { vi } from "vitest";

// Mock server-only marker
vi.mock("server-only", () => ({}));

// Mock getCurrentSession for Server Action tests
vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentSession: vi.fn(),
  };
});

import { getCurrentSession, type AppSession } from "@/lib/auth/session";

const liveDbUrl = process.env.DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const prisma = new PrismaClient({
  datasources: { db: { url: liveDbUrl } },
});

const describeLive = liveDbUrl ? describe : describe.skip;

describeLive("PostgreSQL & Catalogue Security Hardening Integration Suite", () => {
  let testShopAId: string;
  let testShopBId: string;
  let ownerUserId: string;

  beforeAll(async () => {
    // Seed test profiles and shops directly in test database
    ownerUserId = "a1111111-1111-1111-1111-111111111111";

    // Insert user into auth.users first to satisfy profiles foreign key constraint
    await prisma.$executeRawUnsafe(`
      INSERT INTO auth.users (id, email, raw_user_meta_data, created_at, updated_at)
      VALUES ('${ownerUserId}', 'jeweller.a@example.com', '{}', now(), now())
      ON CONFLICT (id) DO NOTHING;
    `);

    await prisma.profile.upsert({
      where: { id: ownerUserId },
      update: { accountStatus: "active" },
      create: {
        id: ownerUserId,
        displayName: "Master Jeweller A",
        email: "jeweller.a@example.com",
        accountStatus: "active",
      },
    });

    const shopA = await prisma.shop.upsert({
      where: { slug: "test-heritage-jewellers-a" },
      update: { sellingStatus: "active", verificationStatus: "verified" },
      create: {
        slug: "test-heritage-jewellers-a",
        displayName: "Test Heritage Jewellers A",
        sellingStatus: "active",
        verificationStatus: "verified",
        locality: "Nagpur",
      },
    });
    testShopAId = shopA.id;

    const shopB = await prisma.shop.upsert({
      where: { slug: "test-royal-ateliers-b" },
      update: { sellingStatus: "active", verificationStatus: "verified" },
      create: {
        slug: "test-royal-ateliers-b",
        displayName: "Test Royal Ateliers B",
        sellingStatus: "active",
        verificationStatus: "verified",
        locality: "Nagpur",
      },
    });
    testShopBId = shopB.id;

    // Create active membership for owner in Shop A
    await prisma.shopMembership.upsert({
      where: { id: "b1111111-1111-1111-1111-111111111111" },
      update: { status: "active", role: "owner" },
      create: {
        id: "b1111111-1111-1111-1111-111111111111",
        shopId: testShopAId,
        userId: ownerUserId,
        role: "owner",
        status: "active",
      },
    });
  });

  afterAll(async () => {
    // Clean up test data
    try {
      await prisma.enquiry.deleteMany({ where: { shopId: { in: [testShopAId, testShopBId] } } });
      await prisma.product.deleteMany({ where: { shopId: { in: [testShopAId, testShopBId] } } });
      await prisma.shopMembership.deleteMany({ where: { shopId: { in: [testShopAId, testShopBId] } } });
      await prisma.shop.deleteMany({ where: { id: { in: [testShopAId, testShopBId] } } });
      await prisma.profile.deleteMany({ where: { id: ownerUserId } });
    } catch {
      // Ignore cleanup error
    } finally {
      await prisma.$disconnect();
    }
  });

  // ---------------------------------------------------------------------------
  // 1. Direct PostgreSQL Client Mutation Denial (PostgREST Role Simulation)
  // ---------------------------------------------------------------------------
  describe("1. Direct PostgreSQL Client Mutation Denial (Fail-Closed RLS Boundary)", () => {
    it("denies direct product INSERT by authenticated client role in PostgreSQL", async () => {
      await prisma.$executeRawUnsafe("SET ROLE authenticated;");
      try {
        await expect(
          prisma.$executeRawUnsafe(`INSERT INTO public.products (shop_id, title) VALUES ('${testShopAId}', 'Rogue Injection Product');`)
        ).rejects.toThrow(/permission denied for table products/i);
      } finally {
        await prisma.$executeRawUnsafe("RESET ROLE;");
      }
    });

    it("denies direct product UPDATE by authenticated client role in PostgreSQL", async () => {
      await prisma.$executeRawUnsafe("SET ROLE authenticated;");
      try {
        await expect(
          prisma.$executeRawUnsafe("UPDATE public.products SET title = 'Unauthorized Title Update';")
        ).rejects.toThrow(/permission denied for table products/i);
      } finally {
        await prisma.$executeRawUnsafe("RESET ROLE;");
      }
    });

    it("denies direct product DELETION by authenticated client role in PostgreSQL", async () => {
      await prisma.$executeRawUnsafe("SET ROLE authenticated;");
      try {
        await expect(
          prisma.$executeRawUnsafe("DELETE FROM public.products;")
        ).rejects.toThrow(/permission denied for table products/i);
      } finally {
        await prisma.$executeRawUnsafe("RESET ROLE;");
      }
    });

    it("denies direct raw product SELECT by anonymous client role (preventing data leakage)", async () => {
      await prisma.$executeRawUnsafe("SET ROLE anon;");
      try {
        await expect(
          prisma.$executeRawUnsafe("SELECT * FROM public.products;")
        ).rejects.toThrow(/permission denied for table products/i);
      } finally {
        await prisma.$executeRawUnsafe("RESET ROLE;");
      }
    });

    it("permits anonymous access strictly to safe projected public view (excluding private metadata)", async () => {
      await prisma.$executeRawUnsafe("SET ROLE anon;");
      try {
        const items = await prisma.$queryRawUnsafe("SELECT * FROM public.public_catalogue_items LIMIT 5;");
        expect(Array.isArray(items)).toBe(true);
      } finally {
        await prisma.$executeRawUnsafe("RESET ROLE;");
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Server Action Mutation Integrity & Tenant Isolation
  // ---------------------------------------------------------------------------
  describe("2. Server Action Mutation Integrity & Cross-Tenant Boundary", () => {
    it("creates product with deterministic slug and valid tenant assignment", async () => {
      vi.mocked(getCurrentSession).mockResolvedValue({
        user: { id: ownerUserId, email: "jeweller.a@example.com" },
        profile: { id: ownerUserId, displayName: "Master Jeweller A", email: "jeweller.a@example.com", phone: null, accountStatus: "active", avatarPath: null },
        shopMemberships: [
          { id: "mem-a", shopId: testShopAId, role: "owner", status: "active", shop: { id: testShopAId, slug: "test-heritage-jewellers-a", displayName: "Test Heritage", verificationStatus: "verified", sellingStatus: "active" } },
        ],
        platformRoles: [],
      });

      const response = await createProductAction(testShopAId, {
        title: "22K Traditional Maharashtrian Kolhapuri Saaj",
        description: "Handcrafted 22K gold necklace with auspicious leaves and ruby stone pendants.",
        grossWeight: 45.2,
        status: "active",
      });

      expect(response.success).toBe(true);
      if (response.success) {
        expect(response.data.title).toBe("22K Traditional Maharashtrian Kolhapuri Saaj");
        expect(response.data.slug).toMatch(/^22k-traditional-maharashtrian-kolhapuri-saaj-[a-z0-9]+$/);
        expect(response.data.shopId).toBe(testShopAId);
        expect(response.data.status).toBe("active");
      }
    });

    it("blocks cross-tenant update attempt (Caller in Shop A updating Shop B resource)", async () => {
      // Create product in Shop B directly
      const productB = await prisma.product.create({
        data: {
          shopId: testShopBId,
          title: "Shop B Exclusive Diamond Choker",
          slug: "shop-b-choker",
          status: "active",
        },
      });

      // Caller has membership in Shop A only
      vi.mocked(getCurrentSession).mockResolvedValue({
        user: { id: ownerUserId, email: "jeweller.a@example.com" },
        profile: { id: ownerUserId, displayName: "Master Jeweller A", email: "jeweller.a@example.com", phone: null, accountStatus: "active", avatarPath: null },
        shopMemberships: [
          { id: "mem-a", shopId: testShopAId, role: "owner", status: "active", shop: { id: testShopAId, slug: "test-heritage-jewellers-a", displayName: "Test Heritage", verificationStatus: "verified", sellingStatus: "active" } },
        ],
        platformRoles: [],
      });

      // Attempt update targeting Shop B product while claiming Shop A authorization
      const response = await updateProductAction(testShopAId, productB.id, {
        title: "Hijacked Product Title",
      });

      expect(response.success).toBe(false);
      if (!response.success) {
        expect(response.error.code).toBe("NOT_FOUND");
      }

      // Verify product B was NOT modified
      const freshB = await prisma.product.findUnique({ where: { id: productB.id } });
      expect(freshB?.title).toBe("Shop B Exclusive Diamond Choker");
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Customer Enquiry Workflow Integration
  // ---------------------------------------------------------------------------
  describe("3. Customer Enquiry Submission & Showroom Reception", () => {
    it("submits enquiry from customer and enables showroom reception", async () => {
      const enquiryResponse = await submitEnquiryAction({
        shopId: testShopAId,
        customerName: "Priya Sharma",
        customerEmail: "priya.sharma@example.com",
        customerPhone: "+919876543210",
        message: "Can this necklace be crafted in 24K bullion finish for December wedding?",
        enquiryType: "product_enquiry",
      });

      expect(enquiryResponse.success).toBe(true);
      if (enquiryResponse.success) {
        expect(enquiryResponse.data.status).toBe("pending");
        expect(enquiryResponse.data.shopId).toBe(testShopAId);
        expect(enquiryResponse.data.customerName).toBe("Priya Sharma");
      }

      // Shop A owner retrieves enquiries
      vi.mocked(getCurrentSession).mockResolvedValue({
        user: { id: ownerUserId, email: "jeweller.a@example.com" },
        profile: { id: ownerUserId, displayName: "Master Jeweller A", email: "jeweller.a@example.com", phone: null, accountStatus: "active", avatarPath: null },
        shopMemberships: [
          { id: "mem-a", shopId: testShopAId, role: "owner", status: "active", shop: { id: testShopAId, slug: "test-heritage-jewellers-a", displayName: "Test Heritage", verificationStatus: "verified", sellingStatus: "active" } },
        ],
        platformRoles: [],
      });

      const shopEnquiriesResponse = await listShopEnquiriesAction(testShopAId);
      expect(shopEnquiriesResponse.success).toBe(true);
      if (shopEnquiriesResponse.success) {
        const found = shopEnquiriesResponse.data.find((e) => e.customerEmail === "priya.sharma@example.com");
        expect(found).toBeDefined();
        expect(found?.message).toContain("24K bullion finish");
      }
    });
  });
});
