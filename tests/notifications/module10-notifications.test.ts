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
  listMyNotificationsAction,
  markNotificationReadAction,
  markAllNotificationsReadAction,
  getMyNotificationPreferencesAction,
  updateMyNotificationPreferencesAction,
  processNotificationOutboxAction,
  listAdminOutboxDeliveriesAction,
  adminRetryFailedOutboxAction,
  createAdminBroadcastAction,
} from "@/actions/notifications";
import {
  dispatchMarketplaceNotification,
  processOutboxQueue,
  getUserNotificationPreferences,
} from "@/lib/notifications/service";
import {
  setNotificationEmailTransport,
  NotificationEmailDeliveryResult,
} from "@/lib/notifications/provider";
import { renderMarketplaceEmail } from "@/lib/notifications/templates";

describe("MODULE 10 — Notifications, Email & Communication Architecture", () => {
  const testRunId = randomUUID().slice(0, 8);

  let customerUser: { id: string; email: string };
  let adminUser: { id: string; email: string };
  let sellerUser: { id: string; email: string };
  let testShopId: string;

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
    // Clear any dangling outbox entries
    await db.notificationOutbox.deleteMany({}).catch(() => {});

    // 1. Create unique test users in auth.users and profiles
    customerUser = {
      id: randomUUID(),
      email: `customer-${testRunId}@aurivon.test`,
    };
    adminUser = {
      id: randomUUID(),
      email: `admin-${testRunId}@aurivon.test`,
    };
    sellerUser = {
      id: randomUUID(),
      email: `seller-${testRunId}@aurivon.test`,
    };

    await seedUser(customerUser.id, `Customer ${testRunId}`, customerUser.email);
    await seedUser(adminUser.id, `Admin ${testRunId}`, adminUser.email);
    await seedUser(sellerUser.id, `Seller ${testRunId}`, sellerUser.email);

    // 2. Assign platform.admin & notifications.manage role to adminUser
    const permManage = await db.platformPermission.upsert({
      where: { code: "notifications.manage" },
      create: { code: "notifications.manage", description: "Manage notifications" },
      update: {},
    });
    const permRead = await db.platformPermission.upsert({
      where: { code: "notifications.read" },
      create: { code: "notifications.read", description: "Read notifications" },
      update: {},
    });

    await db.platformRolePermission.upsert({
      where: {
        roleCode_permissionId: {
          roleCode: "platform_admin",
          permissionId: permManage.id,
        },
      },
      create: { roleCode: "platform_admin", permissionId: permManage.id },
      update: {},
    });
    await db.platformRolePermission.upsert({
      where: {
        roleCode_permissionId: {
          roleCode: "platform_admin",
          permissionId: permRead.id,
        },
      },
      create: { roleCode: "platform_admin", permissionId: permRead.id },
      update: {},
    });

    await db.platformRoleAssignment.create({
      data: {
        userId: adminUser.id,
        roleCode: "platform_admin",
      },
    });

    // 3. Create test shop and assign seller membership
    const shop = await db.shop.create({
      data: {
        displayName: `AURIVON Test Showroom ${testRunId}`,
        legalName: `AURIVON Test Showroom ${testRunId} Pvt Ltd`,
        slug: `aurivon-test-showroom-${testRunId}`,
        locality: "Dharampeth",
        contactEmail: sellerUser.email,
        verificationStatus: "verified",
        sellingStatus: "active",
      },
    });
    testShopId = shop.id;

    await db.shopMembership.create({
      data: {
        shopId: testShopId,
        userId: sellerUser.id,
        role: "owner",
        status: "active",
      },
    });
  });

  afterAll(async () => {
    // Reset test email transport
    setNotificationEmailTransport(null);

    // Teardown test records
    await db.notificationOutbox
      .deleteMany({
        where: {
          OR: [
            { recipientUserId: customerUser.id },
            { recipientUserId: adminUser.id },
            { recipientUserId: sellerUser.id },
          ],
        },
      })
      .catch(() => {});

    await db.adminBroadcast
      .deleteMany({
        where: { initiatorAdminId: adminUser.id },
      })
      .catch(() => {});

    await db.notification
      .deleteMany({
        where: {
          recipientUserId: { in: [customerUser.id, adminUser.id, sellerUser.id] },
        },
      })
      .catch(() => {});

    await db.notificationPreference
      .deleteMany({
        where: { userId: { in: [customerUser.id, adminUser.id, sellerUser.id] } },
      })
      .catch(() => {});

    if (testShopId) {
      await db.shopMembership
        .deleteMany({ where: { shopId: testShopId } })
        .catch(() => {});
      await db.shop.delete({ where: { id: testShopId } }).catch(() => {});
    }

    await db.platformRoleAssignment
      .deleteMany({ where: { userId: adminUser.id } })
      .catch(() => {});

    // Note: Profiles referenced by immutable append-only audit_logs are preserved under ON DELETE RESTRICT
    await db.profile
      .deleteMany({
        where: { id: { in: [customerUser.id, sellerUser.id] } },
      })
      .catch(() => {});
  });

  afterEach(() => {
    setNotificationEmailTransport(null);
    vi.mocked(getCurrentSession).mockReset();
  });

  function mockSession(user: { id: string; email: string }, platformRoles: string[] = []): AppSession {
    const session: AppSession = {
      user: { id: user.id, email: user.email },
      profile: {
        id: user.id,
        displayName: user.email.split("@")[0],
        email: user.email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles,
    };
    vi.mocked(getCurrentSession).mockResolvedValue(session);
    return session;
  }

  // ---------------------------------------------------------------------------
  // 1. BRAND INTEGRITY & TEMPLATE RENDERING
  // ---------------------------------------------------------------------------
  describe("1. Brand Integrity & Email Template Rendering", () => {
    it("renders email templates exclusively with AURIVON branding and token colors", () => {
      const rendered = renderMarketplaceEmail({
        recipientName: "Aarav Sharma",
        eventType: "order_created",
        title: "Order Confirmed #ORD-1001",
        safePreview: "Your 22K gold necklace order has been placed successfully.",
        targetPath: "/account",
        additionalDetails: {
          Showroom: "Tanishq Nagpur Showroom",
          CollectionPass: "CLP-9821-4432",
        },
      });

      expect(rendered.subject).toBe("AURIVON: Order Confirmed #ORD-1001");
      expect(rendered.html).toContain("AURIVON");
      expect(rendered.html).toContain("#FAF8F5"); // Canvas background
      expect(rendered.html).toContain("#B38738"); // Brand gold
      expect(rendered.html).toContain("#722631"); // Brand burgundy
      expect(rendered.html).not.toMatch(/swarnasetu/i);
      expect(rendered.text).toContain("AURIVON MARKETPLACE");
      expect(rendered.text).toContain("CLP-9821-4432");
    });
  });

  // ---------------------------------------------------------------------------
  // 2. PREFERENCE MANAGEMENT & MANDATORY SECURITY INVARIANT
  // ---------------------------------------------------------------------------
  describe("2. Preference Management & Mandatory Security Invariant", () => {
    it("returns default preferences when none exist", async () => {
      mockSession(customerUser);
      const res = await getMyNotificationPreferencesAction();
      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Failed");
      expect(res.data.inAppEnabled).toBe(true);
      expect(res.data.emailEnabled).toBe(true);
      expect(res.data.orderUpdates).toBe(true);
      expect(res.data.securityAlerts).toBe(true);
    });

    it("persists updated preference toggles but locks mandatory security alerts to true", async () => {
      mockSession(customerUser);

      // Attempt to opt out of order updates and maliciously disable securityAlerts
      const res = await updateMyNotificationPreferencesAction({
        inAppEnabled: true,
        emailEnabled: false,
        orderUpdates: false,
        paymentUpdates: true,
        enquiryUpdates: false,
        customRequestUpdates: true,
        quotationUpdates: true,
        inventoryAlerts: false,
        moderationAlerts: true,
        securityAlerts: false, // Malicious opt-out attempt
      });

      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Failed");
      expect(res.data.emailEnabled).toBe(false);
      expect(res.data.orderUpdates).toBe(false);
      expect(res.data.enquiryUpdates).toBe(false);
      // Mandatory security invariant: MUST be true regardless
      expect(res.data.securityAlerts).toBe(true);

      const dbRow = await db.notificationPreference.findUnique({
        where: { userId: customerUser.id },
      });
      expect(dbRow?.securityAlerts).toBe(true);
      expect(dbRow?.emailEnabled).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. PREFERENCE ENFORCEMENT & MANDATORY SECURITY OVERRIDE IN DISPATCH
  // ---------------------------------------------------------------------------
  describe("3. Preference Enforcement & Mandatory Security Dispatch", () => {
    it("respects user opt-outs for ordinary marketplace categories", async () => {
      // Customer has emailEnabled: false and orderUpdates: false
      const orderNotificationKey = `test_order_${randomUUID()}`;
      await dispatchMarketplaceNotification({
        recipientUserId: customerUser.id,
        eventType: "order_created",
        category: "order",
        entityType: "order",
        entityId: randomUUID(),
        title: "Order Placed",
        safePreview: "Your order was placed.",
        targetPath: "/account",
        idempotencyBaseKey: orderNotificationKey,
      });

      // In-app should be marked skipped_preference because orderUpdates is false
      const inApp = await db.notification.findUnique({
        where: { idempotencyKey: `${orderNotificationKey}:${customerUser.id}:in_app` },
      });
      expect(inApp?.deliveryStatus).toBe("skipped_preference");

      // Outbox should be marked skipped_preference because emailEnabled is false
      const outbox = await db.notificationOutbox.findUnique({
        where: { idempotencyKey: `${orderNotificationKey}:${customerUser.id}:outbox` },
      });
      expect(outbox?.status).toBe("skipped_preference");
    });

    it("strictly overrides opt-outs for mandatory security alerts", async () => {
      // Customer has emailEnabled: false and inAppEnabled could be turned off
      const secNotificationKey = `test_sec_${randomUUID()}`;
      await dispatchMarketplaceNotification({
        recipientUserId: customerUser.id,
        eventType: "security_alert",
        category: "security",
        entityType: "profile",
        entityId: customerUser.id,
        title: "Unrecognized Login Detected",
        safePreview: "A login attempt was made from an unrecognized IP address.",
        targetPath: "/account",
        idempotencyBaseKey: secNotificationKey,
      });

      // Security alerts MUST be stored in-app regardless of user toggles
      const inApp = await db.notification.findUnique({
        where: { idempotencyKey: `${secNotificationKey}:${customerUser.id}:in_app` },
      });
      expect(inApp?.deliveryStatus).toBe("stored");

      // Security alerts MUST be queued in outbox with pending status regardless of emailEnabled: false
      const outbox = await db.notificationOutbox.findUnique({
        where: { idempotencyKey: `${secNotificationKey}:${customerUser.id}:outbox` },
      });
      expect(outbox?.status).toBe("pending");
    });
  });

  // ---------------------------------------------------------------------------
  // 4. OUTBOX QUEUE PROCESSING, EXPONENTIAL BACKOFF & DEAD LETTER
  // ---------------------------------------------------------------------------
  describe("4. Outbox Queue Processing & Bounded Retry Backoff", () => {
    it("successfully delivers pending outbox entries when transport succeeds", async () => {
      // Register mock test transport
      const dispatchedPayloads: any[] = [];
      setNotificationEmailTransport(async (payload) => {
        dispatchedPayloads.push(payload);
        return {
          status: "sent",
          providerName: "custom_test_transport",
          errorMessage: null,
        };
      });

      // Create a pending outbox entry directly
      const outboxKey = `test_delivery_${randomUUID()}`;
      const entry = await db.notificationOutbox.create({
        data: {
          recipientUserId: customerUser.id,
          recipientEmail: customerUser.email,
          recipientName: "Test Customer",
          eventType: "order_created",
          category: "order",
          subject: "AURIVON: Order Confirmed",
          bodyHtml: "<p>Order confirmed</p>",
          bodyText: "Order confirmed",
          status: "pending",
          nextRetryAt: new Date(),
          idempotencyKey: outboxKey,
        },
      });

      // Process outbox queue
      const result = await processOutboxQueue({ batchSize: 50, maxAttempts: 3 });
      expect(result.deliveredCount).toBeGreaterThanOrEqual(1);

      const updated = await db.notificationOutbox.findUnique({
        where: { id: entry.id },
      });
      expect(updated?.status).toBe("delivered");
      expect(updated?.deliveredAt).not.toBeNull();
      expect(updated?.attempts).toBe(1);
      expect(dispatchedPayloads.length).toBeGreaterThanOrEqual(1);
    });

    it("applies exponential backoff on delivery failure and transitions to dead_letter after maxAttempts", async () => {
      // Transport that always fails
      setNotificationEmailTransport(async () => {
        return {
          status: "failed",
          providerName: "custom_fail_transport",
          errorMessage: "SMTP Connection Timed Out",
        };
      });

      const outboxKey = `test_fail_${randomUUID()}`;
      const entry = await db.notificationOutbox.create({
        data: {
          recipientUserId: customerUser.id,
          recipientEmail: customerUser.email,
          eventType: "order_created",
          category: "order",
          subject: "AURIVON: Fail Test",
          bodyHtml: "<p>Fail</p>",
          bodyText: "Fail",
          status: "pending",
          attempts: 2, // 1 attempt remaining before maxAttempts (3)
          maxAttempts: 3,
          nextRetryAt: new Date(),
          idempotencyKey: outboxKey,
        },
      });

      // Attempt 3 should fail and move entry to dead_letter
      const result = await processOutboxQueue({ batchSize: 50, maxAttempts: 3 });
      expect(result.deadLetterCount).toBeGreaterThanOrEqual(1);

      const deadEntry = await db.notificationOutbox.findUnique({
        where: { id: entry.id },
      });
      expect(deadEntry?.status).toBe("dead_letter");
      expect(deadEntry?.attempts).toBe(3);
      expect(deadEntry?.lastError).toContain("SMTP Connection Timed Out");
    });
  });

  // ---------------------------------------------------------------------------
  // 5. ADMIN NOTIFICATION GOVERNANCE & BROADCASTS
  // ---------------------------------------------------------------------------
  describe("5. Admin Governance & Platform Broadcasts", () => {
    it("rejects non-admin users from reading outbox ledger fail-closed", async () => {
      mockSession(customerUser); // ordinary customer
      const res = await listAdminOutboxDeliveriesAction();
      expect(res.success).toBe(false);
      if (res.success) throw new Error("Expected failure");
      expect(res.error.message).toMatch(/authority|permission/i);
    });

    it("allows authorized admin to list outbox deliveries", async () => {
      mockSession(adminUser, ["platform_admin"]);
      const res = await listAdminOutboxDeliveriesAction({ limit: 10 });
      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Failed");
      expect(Array.isArray(res.data.items)).toBe(true);
    });

    it("allows admin to requeue a dead_letter outbox entry with audit logging", async () => {
      mockSession(adminUser, ["platform_admin"]);

      // Create dead_letter row
      const dead = await db.notificationOutbox.create({
        data: {
          recipientUserId: customerUser.id,
          recipientEmail: customerUser.email,
          eventType: "order_created",
          category: "order",
          subject: "AURIVON: Dead Letter Requeue Test",
          bodyHtml: "<p>Retry</p>",
          bodyText: "Retry",
          status: "dead_letter",
          attempts: 3,
          idempotencyKey: `dead_requeue_${randomUUID()}`,
          lastError: "Delivery timed out",
        },
      });

      const res = await adminRetryFailedOutboxAction({ outboxId: dead.id });
      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Failed");
      expect(res.data.status).toBe("pending");

      const refreshed = await db.notificationOutbox.findUnique({
        where: { id: dead.id },
      });
      expect(refreshed?.status).toBe("pending");
      expect(refreshed?.attempts).toBe(0);
      expect(refreshed?.lastError).toBeNull();

      // Check audit log
      const audit = await db.auditLog.findFirst({
        where: {
          action: "outbox.retry",
          entityId: dead.id,
        },
      });
      expect(audit).not.toBeNull();
      expect(audit?.actorId).toBe(adminUser.id);
    });

    it("creates controlled admin broadcast with audience filtering and audit trail", async () => {
      mockSession(adminUser, ["platform_admin"]);

      const broadcastTitle = `Festive Season Greetings ${testRunId}`;
      const res = await createAdminBroadcastAction({
        targetAudience: "sellers_only",
        title: broadcastTitle,
        message: "Wishing all Nagpur showroom partners a prosperous festive season.",
        targetPath: "/seller/dashboard",
      });

      expect(res.success).toBe(true);
      if (!res.success) throw new Error("Failed");
      expect(res.data.title).toBe(broadcastTitle);
      expect(res.data.totalRecipients).toBeGreaterThanOrEqual(1);

      // Verify in-app notification arrived for sellerUser
      const sellerNotification = await db.notification.findFirst({
        where: {
          recipientUserId: sellerUser.id,
          deliveryChannel: "in_app",
          eventType: "admin_broadcast",
          title: broadcastTitle,
        },
      });
      expect(sellerNotification).not.toBeNull();
      expect(sellerNotification?.deliveryStatus).toBe("stored");

      // Verify customerUser did NOT receive the seller-only broadcast
      const customerNotification = await db.notification.findFirst({
        where: {
          recipientUserId: customerUser.id,
          deliveryChannel: "in_app",
          eventType: "admin_broadcast",
          title: broadcastTitle,
        },
      });
      expect(customerNotification).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // 6. IN-APP NOTIFICATIONS WORKSPACE & MARK AS READ
  // ---------------------------------------------------------------------------
  describe("6. In-App Notifications Workspace & Mark As Read", () => {
    it("lists notifications and transitions read state individually and in bulk", async () => {
      mockSession(customerUser);

      // Create two in-app notifications
      const n1 = await db.notification.create({
        data: {
          recipientUserId: customerUser.id,
          eventType: "quotation_issued",
          entityType: "quotation",
          entityId: randomUUID(),
          title: "New Quotation Issued",
          safePreview: "Jeweller issued quotation.",
          targetPath: "/account",
          deliveryChannel: "in_app",
          deliveryStatus: "stored",
          idempotencyKey: `in_app_test_1_${randomUUID()}`,
        },
      });

      const n2 = await db.notification.create({
        data: {
          recipientUserId: customerUser.id,
          eventType: "quotation_issued",
          entityType: "quotation",
          entityId: randomUUID(),
          title: "Second Quotation Issued",
          safePreview: "Jeweller issued quotation 2.",
          targetPath: "/account",
          deliveryChannel: "in_app",
          deliveryStatus: "stored",
          idempotencyKey: `in_app_test_2_${randomUUID()}`,
        },
      });

      // List my notifications
      const listRes = await listMyNotificationsAction({ unreadOnly: true });
      expect(listRes.success).toBe(true);
      if (!listRes.success) throw new Error("Failed");
      expect(listRes.data.unreadCount).toBeGreaterThanOrEqual(2);

      // Mark first notification as read
      const mark1 = await markNotificationReadAction(n1.id);
      expect(mark1.success).toBe(true);

      const check1 = await db.notification.findUnique({ where: { id: n1.id } });
      expect(check1?.readAt).not.toBeNull();

      // Mark all notifications as read
      const markAll = await markAllNotificationsReadAction();
      expect(markAll.success).toBe(true);
      if (!markAll.success) throw new Error("Failed");
      expect(markAll.data.markedCount).toBeGreaterThanOrEqual(1);

      const listAfter = await listMyNotificationsAction({ unreadOnly: true });
      expect(listAfter.success).toBe(true);
      if (!listAfter.success) throw new Error("Failed");
      expect(listAfter.data.unreadCount).toBe(0);
    });
  });
});
