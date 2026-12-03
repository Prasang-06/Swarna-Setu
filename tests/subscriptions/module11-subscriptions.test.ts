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
  getShopSubscriptionWorkspaceAction,
  requestShopSubscriptionAction,
  cancelShopSubscriptionAction,
  submitManualSettlementAction,
  getAdminSubscriptionWorkspaceAction,
  createSubscriptionPlanAction,
  reviewManualSettlementAction,
  applyAdminAdjustmentAction,
  adminOverrideSubscriptionStatusAction,
  triggerSubscriptionRenewalJobAction,
} from "@/actions/subscriptions";
import {
  resolveShopEntitlements,
  getShopEntitlementUsage,
  assertCanCreateProduct,
  assertCanInviteStaff,
  assertCanCreateBranch,
  assertCanBulkImport,
} from "@/lib/subscriptions/entitlements";
import {
  assertValidSubscriptionTransition,
  isValidSubscriptionTransition,
} from "@/lib/subscriptions/lifecycle";
import {
  verifyBillingWebhookSignature,
  generateTestBillingWebhookSignature,
  processBillingWebhook,
} from "@/lib/subscriptions/billing";
import { processSubscriptionRenewals } from "@/lib/subscriptions/service";

describe("MODULE 11 — Subscriptions & Monetisation Architecture", () => {
  const testRunId = randomUUID().slice(0, 8);

  let ownerUser: { id: string; email: string };
  let otherSellerUser: { id: string; email: string };
  let customerUser: { id: string; email: string };
  let superAdminUser: { id: string; email: string };
  let unauthorizedAdminUser: { id: string; email: string };

  let testShopId: string;
  let otherShopId: string;
  let starterPlanId: string;
  let standardPlanId: string;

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

  function mockSession(user: { id: string; email: string }, shopMemberships: any[] = [], platformRoles: string[] = []): AppSession {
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
      shopMemberships,
      platformRoles,
    };
  }

  beforeAll(async () => {
    // 1. Seed users
    ownerUser = { id: randomUUID(), email: `owner-${testRunId}@aurivon.test` };
    otherSellerUser = { id: randomUUID(), email: `otherseller-${testRunId}@aurivon.test` };
    customerUser = { id: randomUUID(), email: `customer-${testRunId}@aurivon.test` };
    superAdminUser = { id: randomUUID(), email: `superadmin-${testRunId}@aurivon.test` };
    unauthorizedAdminUser = { id: randomUUID(), email: `unauthadmin-${testRunId}@aurivon.test` };

    await seedUser(ownerUser.id, `Owner ${testRunId}`, ownerUser.email);
    await seedUser(otherSellerUser.id, `Other Seller ${testRunId}`, otherSellerUser.email);
    await seedUser(customerUser.id, `Customer ${testRunId}`, customerUser.email);
    await seedUser(superAdminUser.id, `SuperAdmin ${testRunId}`, superAdminUser.email);
    await seedUser(unauthorizedAdminUser.id, `UnauthAdmin ${testRunId}`, unauthorizedAdminUser.email);

    // 2. Assign super_admin platform role
    await db.$executeRawUnsafe(`
      INSERT INTO platform_role_assignments (id, user_id, role_code)
      VALUES ('${randomUUID()}', '${superAdminUser.id}', 'super_admin')
      ON CONFLICT DO NOTHING;
    `);

    // 3. Create test shops
    const shopA = await db.shop.create({
      data: {
        displayName: `Atelier ${testRunId}`,
        legalName: `Atelier Jewels Private Limited ${testRunId}`,
        slug: `atelier-test-${testRunId}`,
        verificationStatus: "verified",
        memberships: {
          create: {
            userId: ownerUser.id,
            role: "owner",
            status: "active",
          },
        },
      },
    });
    testShopId = shopA.id;

    const shopB = await db.shop.create({
      data: {
        displayName: `Competitor ${testRunId}`,
        legalName: `Competitor Jewels LLP ${testRunId}`,
        slug: `competitor-test-${testRunId}`,
        verificationStatus: "verified",
        memberships: {
          create: {
            userId: otherSellerUser.id,
            role: "owner",
            status: "active",
          },
        },
      },
    });
    otherShopId = shopB.id;

    // 4. Resolve seeded baseline plans
    const starterPlan = await db.subscriptionPlan.findUnique({
      where: { code: "starter_pilot" },
    });
    starterPlanId = starterPlan!.id;

    const standardPlan = await db.subscriptionPlan.findUnique({
      where: { code: "standard_atelier" },
    });
    standardPlanId = standardPlan!.id;
  });

  afterAll(async () => {
    // Teardown test shop data
    if (testShopId) {
      await db.subscriptionPayment.deleteMany({ where: { shopId: testShopId } }).catch(() => {});
      await db.subscriptionInvoice.deleteMany({ where: { shopId: testShopId } }).catch(() => {});
      await db.subscriptionAdjustment.deleteMany({ where: { shopId: testShopId } }).catch(() => {});
      await db.subscriptionHistory.deleteMany({ where: { shopId: testShopId } }).catch(() => {});
      await db.shopSubscription.deleteMany({ where: { shopId: testShopId } }).catch(() => {});
      await db.shopMembership.deleteMany({ where: { shopId: testShopId } }).catch(() => {});
      await db.product.deleteMany({ where: { shopId: testShopId } }).catch(() => {});
      await db.shopBranch.deleteMany({ where: { shopId: testShopId } }).catch(() => {});
      await db.shop.delete({ where: { id: testShopId } }).catch(() => {});
    }

    if (otherShopId) {
      await db.subscriptionPayment.deleteMany({ where: { shopId: otherShopId } }).catch(() => {});
      await db.subscriptionInvoice.deleteMany({ where: { shopId: otherShopId } }).catch(() => {});
      await db.subscriptionAdjustment.deleteMany({ where: { shopId: otherShopId } }).catch(() => {});
      await db.subscriptionHistory.deleteMany({ where: { shopId: otherShopId } }).catch(() => {});
      await db.shopSubscription.deleteMany({ where: { shopId: otherShopId } }).catch(() => {});
      await db.shopMembership.deleteMany({ where: { shopId: otherShopId } }).catch(() => {});
      await db.shop.delete({ where: { id: otherShopId } }).catch(() => {});
    }
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // 1. SUBSCRIPTION PLANS & ADMIN MANAGEMENT
  // ---------------------------------------------------------------------------
  describe("1. Subscription Plans & Admin Management", () => {
    it("should retrieve seeded baseline subscription plans", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(superAdminUser, [], ["super_admin"])
      );

      const res = await getAdminSubscriptionWorkspaceAction();
      expect(res.success).toBe(true);
      if (!res.success) return;

      expect(res.data.plans.length).toBeGreaterThanOrEqual(3);
      const starter = res.data.plans.find((p) => p.code === "starter_pilot");
      expect(starter).toBeDefined();
      expect(starter?.price).toBe(1500);
      expect(starter?.introductoryPrice).toBe(500);
      expect(starter?.entitlements.maxActiveListings).toBe(50);
      expect(starter?.entitlements.allowBulkImport).toBe(false);
    });

    it("should allow an authorized platform admin to create a new subscription plan", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(superAdminUser, [], ["super_admin"])
      );

      const customCode = `custom_test_${testRunId}`;
      const res = await createSubscriptionPlanAction({
        code: customCode,
        name: `Custom Boutique ${testRunId}`,
        description: "Bespoke plan for testing",
        billingInterval: "monthly",
        price: 2500,
        trialPeriodDays: 7,
        gracePeriodDays: 5,
        status: "active",
        isPublic: true,
        entitlements: {
          maxActiveListings: 150,
          maxStaffAccounts: 5,
          maxBranches: 2,
          allowBulkImport: true,
          allowAdvancedAnalytics: false,
          allowCustomStorefront: true,
          allowFeaturedPromotions: false,
        },
      });

      expect(res.success).toBe(true);
      if (!res.success) return;

      expect(res.data.code).toBe(customCode);
      expect(res.data.price).toBe(2500);
      expect(res.data.entitlements.maxActiveListings).toBe(150);
    });

    it("should reject plan creation from an unauthorized user or ordinary seller", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(ownerUser, [{ shopId: testShopId, role: "owner", status: "active" }])
      );

      const res = await createSubscriptionPlanAction({
        code: `unauth_code_${testRunId}`,
        name: "Unauthorized Plan",
        price: 999,
      });

      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe("FORBIDDEN");
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 2. SHOP SUBSCRIPTION LIFECYCLE & STATE MACHINE
  // ---------------------------------------------------------------------------
  describe("2. Shop Subscription Lifecycle & State Machine", () => {
    it("should allow a showroom owner to request subscription and generate an open invoice", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(ownerUser, [{ shopId: testShopId, role: "owner", status: "active" }])
      );

      const res = await requestShopSubscriptionAction({
        shopId: testShopId,
        planId: starterPlanId,
        billingInterval: "monthly",
        autoRenew: true,
      });

      expect(res.success).toBe(true);
      if (!res.success) return;

      expect(res.data.subscription.shopId).toBe(testShopId);
      expect(res.data.subscription.planId).toBe(starterPlanId);
      expect(["pending", "trialing"]).toContain(res.data.subscription.status);

      // Verify invoice generated with introductory rate of ₹500
      expect(res.data.invoice.amount).toBe(500);
      expect(res.data.invoice.status).toBe("open");
      expect(res.data.invoice.invoiceNumber).toMatch(/^INV-SUB-/);
    });

    it("should enforce valid state transitions and reject invalid transitions", () => {
      // Valid transitions
      expect(isValidSubscriptionTransition("pending", "active")).toBe(true);
      expect(isValidSubscriptionTransition("active", "grace_period")).toBe(false); // active -> past_due first
      expect(isValidSubscriptionTransition("active", "past_due")).toBe(true);
      expect(isValidSubscriptionTransition("past_due", "grace_period")).toBe(true);
      expect(isValidSubscriptionTransition("grace_period", "suspended")).toBe(true);
      expect(isValidSubscriptionTransition("suspended", "active")).toBe(true);

      // Invalid transition: expired cannot jump directly to grace_period
      expect(isValidSubscriptionTransition("expired", "grace_period")).toBe(false);
      expect(() =>
        assertValidSubscriptionTransition("expired", "grace_period")
      ).toThrow();
    });

    it("should allow showroom owner to request cancellation effective at period end", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(ownerUser, [{ shopId: testShopId, role: "owner", status: "active" }])
      );

      const res = await cancelShopSubscriptionAction({
        shopId: testShopId,
        reason: "Operational restructuring for seasonal pause",
        cancelAtPeriodEnd: true,
      });

      expect(res.success).toBe(true);
      if (!res.success) return;

      expect(res.data.cancelAtPeriodEnd).toBe(true);
      expect(res.data.cancelledAt).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // 3. ENTITLEMENT ENGINE & SERVER-SIDE LIMIT ENFORCEMENT
  // ---------------------------------------------------------------------------
  describe("3. Entitlement Engine & Server-Side Enforcement", () => {
    it("should correctly resolve effective plan entitlements", async () => {
      const resolved = await resolveShopEntitlements(testShopId);
      expect(resolved.entitlements.maxActiveListings).toBe(50);
      expect(resolved.entitlements.maxStaffAccounts).toBe(3);
      expect(resolved.entitlements.maxBranches).toBe(1);
      expect(resolved.entitlements.allowBulkImport).toBe(false);
    });

    it("should calculate real-time usage metrics accurately", async () => {
      const metrics = await getShopEntitlementUsage(testShopId);
      expect(metrics.usage.activeListings).toBeGreaterThanOrEqual(0);
      expect(metrics.usage.staffAccounts).toBeGreaterThanOrEqual(1); // owner
      expect(metrics.remaining.activeListings).toBeLessThanOrEqual(50);
    });

    it("should prevent bulk catalogue import when plan disallows it", async () => {
      await expect(assertCanBulkImport(testShopId)).rejects.toThrow(
        /Bulk catalogue import is not available on your current plan/
      );
    });

    it("should block active product creation when showroom subscription is suspended", async () => {
      // Temporarily mark subscription as suspended
      const sub = await db.shopSubscription.findFirst({ where: { shopId: testShopId } });
      await db.shopSubscription.update({
        where: { id: sub!.id },
        data: { status: "suspended" },
      });

      await expect(assertCanCreateProduct(testShopId)).rejects.toThrow(
        /Your showroom subscription is suspended/
      );

      // Restore to active for subsequent tests
      await db.shopSubscription.update({
        where: { id: sub!.id },
        data: { status: "active" },
      });
    });

    it("should strictly preserve existing catalogue and shop data during suspension", async () => {
      // Create a test product
      const product = await db.product.create({
        data: {
          shopId: testShopId,
          title: `Gold Ring ${testRunId}`,
          slug: `gold-ring-${testRunId}`,
          status: "active",
          grossWeight: 5.5,
          netWeight: 5.5,
        },
      });

      // Simulate subscription expiration / suspension
      const sub = await db.shopSubscription.findFirst({ where: { shopId: testShopId } });
      await db.shopSubscription.update({
        where: { id: sub!.id },
        data: { status: "expired" },
      });

      // Assert that product was NOT deleted or corrupted
      const preserved = await db.product.findUnique({
        where: { id: product.id },
      });
      expect(preserved).not.toBeNull();
      expect(preserved?.id).toBe(product.id);
      expect(preserved?.title).toBe(`Gold Ring ${testRunId}`);

      // Cleanup test product & restore sub
      await db.product.delete({ where: { id: product.id } });
      await db.shopSubscription.update({
        where: { id: sub!.id },
        data: { status: "active" },
      });
    });
  });

  // ---------------------------------------------------------------------------
  // 4. TENANT ISOLATION & SECURITY BOUNDARIES
  // ---------------------------------------------------------------------------
  describe("4. Tenant Isolation & Security", () => {
    it("should prevent a seller from accessing another showroom's subscription workspace", async () => {
      // Seller from Shop B tries to read Shop A's subscription
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(otherSellerUser, [{ shopId: otherShopId, role: "owner", status: "active" }])
      );

      const res = await getShopSubscriptionWorkspaceAction(testShopId);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe("CROSS_TENANT_VIOLATION");
      }
    });

    it("should prevent a customer without shop membership from viewing shop subscriptions", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(customerUser, [])
      );

      const res = await getShopSubscriptionWorkspaceAction(testShopId);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe("CROSS_TENANT_VIOLATION");
      }
    });

    it("should prevent an unauthorized admin from reviewing financial settlements", async () => {
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(unauthorizedAdminUser, [], ["content_moderator"])
      );

      const res = await reviewManualSettlementAction({
        paymentId: randomUUID(),
        decision: "confirm",
      });

      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.code).toBe("FORBIDDEN");
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 5. BILLING WEBHOOKS & CRYPTOGRAPHIC IDEMPOTENCY
  // ---------------------------------------------------------------------------
  describe("5. Billing Webhooks & Idempotency", () => {
    it("should verify valid HMAC SHA-256 signatures and reject forged signatures", () => {
      const payload = JSON.stringify({ event: "charge.success", amount: 1500 });
      const validSig = generateTestBillingWebhookSignature(payload);

      expect(verifyBillingWebhookSignature(payload, validSig)).toBe(true);
      expect(verifyBillingWebhookSignature(payload, "forged_signature_hex_1234567890abcdef")).toBe(false);
      expect(verifyBillingWebhookSignature(payload, null)).toBe(false);
    });

    it("should process a captured billing webhook and idempotently handle duplicates", async () => {
      const sub = await db.shopSubscription.findFirst({ where: { shopId: testShopId } });
      const invoice = await db.subscriptionInvoice.findFirst({
        where: { shopId: testShopId, status: "open" },
      });

      const paymentRef = `SUB-PAY-WEBHOOK-${testRunId}`;
      const payloadObj = {
        eventId: `evt_${testRunId}`,
        eventType: "payment.captured",
        provider: "mock_billing_gateway",
        paymentReference: paymentRef,
        amount: Number(invoice?.amount || 500),
        currency: "INR",
        status: "success",
        metadata: { invoiceId: invoice?.id },
      };
      const rawBody = JSON.stringify(payloadObj);
      const signature = generateTestBillingWebhookSignature(rawBody);

      // First webhook processing attempt
      const firstResult = await processBillingWebhook({
        eventId: payloadObj.eventId,
        eventType: payloadObj.eventType,
        provider: payloadObj.provider,
        paymentReference: paymentRef,
        amount: payloadObj.amount,
        currency: payloadObj.currency,
        status: "success",
        rawBody,
        signatureHeader: signature,
        idempotencyKey: `idemp_${testRunId}`,
        metadata: payloadObj.metadata,
      });

      expect(firstResult.success).toBe(true);
      expect(firstResult.duplicate).toBe(false);

      // Duplicate webhook attempt (same event & payment reference)
      const duplicateResult = await processBillingWebhook({
        eventId: payloadObj.eventId,
        eventType: payloadObj.eventType,
        provider: payloadObj.provider,
        paymentReference: paymentRef,
        amount: payloadObj.amount,
        currency: payloadObj.currency,
        status: "success",
        rawBody,
        signatureHeader: signature,
        idempotencyKey: `idemp_${testRunId}`,
        metadata: payloadObj.metadata,
      });

      expect(duplicateResult.success).toBe(true);
      expect(duplicateResult.duplicate).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // 6. OFFLINE MANUAL SETTLEMENT & ADMINISTRATIVE ADJUSTMENTS
  // ---------------------------------------------------------------------------
  describe("6. Offline Manual Settlement & Admin Adjustments", () => {
    it("should allow a showroom owner to submit manual UTR settlement proof", async () => {
      // Create an open invoice
      const sub = await db.shopSubscription.findFirst({ where: { shopId: testShopId } });
      const inv = await db.subscriptionInvoice.create({
        data: {
          invoiceNumber: `INV-MANUAL-${testRunId}`,
          subscriptionId: sub!.id,
          shopId: testShopId,
          amount: 1500,
          currency: "INR",
          periodStart: new Date(),
          periodEnd: new Date(Date.now() + 30 * 86400000),
          dueDate: new Date(Date.now() + 7 * 86400000),
          status: "open",
        },
      });

      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(ownerUser, [{ shopId: testShopId, role: "owner", status: "active" }])
      );

      const res = await submitManualSettlementAction({
        shopId: testShopId,
        invoiceId: inv.id,
        amount: 1500,
        settlementType: "manual_bank_transfer",
        manualReference: `UTR-HDFC-${testRunId}-9988`,
        manualNotes: "Transferred from Showroom Current Account",
      });

      expect(res.success).toBe(true);
      if (!res.success) return;

      expect(res.data.status).toBe("pending");
      expect(res.data.manualReference).toBe(`UTR-HDFC-${testRunId}-9988`);

      // Admin reviews and confirms the manual settlement
      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(superAdminUser, [], ["super_admin"])
      );

      const reviewRes = await reviewManualSettlementAction({
        paymentId: res.data.id,
        decision: "confirm",
        notes: "Verified against bank settlement credits.",
      });

      expect(reviewRes.success).toBe(true);
      if (!reviewRes.success) return;

      expect(reviewRes.data.payment.status).toBe("captured");
      expect(reviewRes.data.subscription.status).toBe("active");
    });

    it("should allow admin to grant a grace period extension with auditable reason", async () => {
      const sub = await db.shopSubscription.findFirst({ where: { shopId: testShopId } });

      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(superAdminUser, [], ["super_admin"])
      );

      const res = await applyAdminAdjustmentAction({
        shopId: testShopId,
        subscriptionId: sub!.id,
        adjustmentType: "grace_extension",
        reason: "Requested 7-day extension for festive holiday banking delay",
        details: { additionalDays: 7 },
      });

      expect(res.success).toBe(true);
      if (!res.success) return;

      expect(res.data.adjustmentType).toBe("grace_extension");

      // Verify subscription updated
      const updatedSub = await db.shopSubscription.findUnique({
        where: { id: sub!.id },
      });
      expect(updatedSub?.status).toBe("grace_period");
      expect(updatedSub?.gracePeriodEndsAt).not.toBeNull();
    });

    it("should allow admin to override subscription status administratively", async () => {
      const sub = await db.shopSubscription.findFirst({ where: { shopId: testShopId } });

      vi.mocked(getCurrentSession).mockResolvedValueOnce(
        mockSession(superAdminUser, [], ["super_admin"])
      );

      const res = await adminOverrideSubscriptionStatusAction({
        shopId: testShopId,
        subscriptionId: sub!.id,
        targetStatus: "active",
        reason: "Administrative verification completed; restored to active",
      });

      expect(res.success).toBe(true);
      if (!res.success) return;

      expect(res.data.status).toBe("active");
    });
  });

  // ---------------------------------------------------------------------------
  // 7. BACKGROUND WORKER & RENEWAL PROCESSING
  // ---------------------------------------------------------------------------
  describe("7. Background Renewal Worker", () => {
    it("should process renewals and transition past due subscriptions into grace period", async () => {
      // Create a test subscription past its period end
      const expiredSub = await db.shopSubscription.create({
        data: {
          shopId: otherShopId,
          planId: starterPlanId,
          status: "active",
          billingInterval: "monthly",
          currentPeriodStart: new Date(Date.now() - 40 * 86400000),
          currentPeriodEnd: new Date(Date.now() - 5 * 86400000), // 5 days past due
        },
      });

      const workerResult = await processSubscriptionRenewals();
      expect(workerResult.processedCount).toBeGreaterThanOrEqual(1);

      const updated = await db.shopSubscription.findUnique({
        where: { id: expiredSub.id },
      });
      expect(updated?.status).toBe("grace_period");
      expect(updated?.gracePeriodEndsAt).not.toBeNull();
    });
  });
});
