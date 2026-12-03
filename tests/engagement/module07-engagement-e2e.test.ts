import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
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
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import {
  submitEnquiryAction,
  listCustomerEnquiriesAction,
  listCustomerEnquiriesWorkspaceAction,
  listShopEnquiriesAction,
  listShopEnquiriesWorkspaceAction,
  updateEnquiryStatusAction,
  addEnquiryInternalNoteAction,
  assignEnquiryMemberAction,
  submitEngagementReportAction,
} from "@/actions/enquiries";
import {
  getCustomRequestStudioOptionsAction,
  createCustomJewelleryRequestAction,
  routeCustomRequestToShowroomsAction,
  uploadCustomRequestAttachmentAction,
  removeCustomRequestAttachmentAction,
  listCustomerCustomRequestsAction,
  updateCustomerCustomRequestStatusAction,
} from "@/actions/custom-requests";
import {
  saveDraftQuotationAction,
  issueDraftQuotationAction,
  issueQuotationAction,
  reviseQuotationAction,
  withdrawQuotationAction,
  listShopQuotationsAction,
  listCustomerQuotationsAction,
  acceptCustomerQuotationAction,
  declineCustomerQuotationAction,
  requestQuotationRevisionAction,
  getQuotationVersionHistoryAction,
} from "@/actions/quotations";
import {
  listMyNotificationsAction,
  markNotificationReadAction,
  markAllNotificationsReadAction,
  getMyNotificationPreferencesAction,
  updateMyNotificationPreferencesAction,
} from "@/actions/notifications";
import {
  listAdminEngagementWorkspaceAction,
  listAdminCustomRequestsAction,
  getAdminQuotationChainAction,
  listAdminEngagementReportsAction,
  reviewAdminEngagementReportAction,
} from "@/actions/admin";
import {
  PRIVATE_CUSTOM_REFERENCES_BUCKET,
  validateCustomReferenceImageBuffer,
} from "@/lib/engagement/attachments";
import { ENQUIRY_HOURLY_CUSTOMER_LIMIT } from "@/lib/engagement/rate-limit";
import {
  setNotificationEmailTransport,
  type OutboundNotificationEmailPayload,
} from "@/lib/notifications/provider";
import { dispatchUserNotification } from "@/lib/notifications/service";
import { GET as attachmentRouteGET } from "@/app/api/engagement/attachments/[...path]/route";

const hasLiveDb = Boolean(process.env.DATABASE_URL);
const describeLive = hasLiveDb ? describe : describe.skip;

function mockSession(session: AppSession | null) {
  vi.mocked(getCurrentSession).mockResolvedValue(session);
}

// Valid 1x1 transparent PNG bytes (>= 12 bytes, passes strict magic-byte validation)
const VALID_1X1_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64"
  )
);

describeLive("Module 07: Customer Engagement & Custom Jewellery E2E Suite", () => {
  const cleanSuffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  const customerAId = randomUUID();
  const customerBId = randomUUID();
  const rateLimitCustomerId = randomUUID();
  const sellerAId = randomUUID();
  const sellerBId = randomUUID();
  const staffReadId = randomUUID();
  const staffManageId = randomUUID();
  const staffUnpermittedId = randomUUID();
  const adminId = randomUUID();

  let shopAId = "";
  let shopBId = "";
  let unverifiedShopId = "";

  let staffReadMemId = "";
  let staffManageMemId = "";
  let staffUnpermittedMemId = "";

  let activeProductAId = "";
  let draftProductAId = "";
  let productBId = "";

  let rootCategoryId = "";
  let subCategoryId = "";

  let createdRateId: string | null = null;
  const uploadedStoragePaths: string[] = [];

  let customerASession!: AppSession;
  let customerBSession!: AppSession;
  let rateLimitCustomerSession!: AppSession;
  let sellerASession!: AppSession;
  let sellerBSession!: AppSession;
  let staffReadSession!: AppSession;
  let staffManageSession!: AppSession;
  let staffUnpermittedSession!: AppSession;
  let adminSession!: AppSession;

  // Shared artifacts created across ordered workflow scenarios
  let primaryProductEnquiryId = "";
  let primaryCustomRequestId = "";
  let customRoutedEnquiryAId = "";
  let activeAttachmentId = "";
  let activeAttachmentPath = "";
  let primaryDraftQuotationId = "";
  let issuedV1QuotationId = "";
  let issuedV2QuotationId = "";
  let quotationGroupId = "";
  let primaryReportId = "";

  afterEach(() => {
    setNotificationEmailTransport(null);
  });

  beforeAll(async () => {
    const users = [
      {
        id: customerAId,
        email: `m07.custA.${cleanSuffix}@example.com`,
        name: "Aarohi Deshpande",
        phone: "+919811001101",
      },
      {
        id: customerBId,
        email: `m07.custB.${cleanSuffix}@example.com`,
        name: "Vikramaditya Joshi",
        phone: "+919811001102",
      },
      {
        id: rateLimitCustomerId,
        email: `m07.ratelimit.${cleanSuffix}@example.com`,
        name: "Rate Limit Tester",
        phone: "+919811001103",
      },
      {
        id: sellerAId,
        email: `m07.sellerA.${cleanSuffix}@example.com`,
        name: "Showroom A Owner",
        phone: "+919811001104",
      },
      {
        id: sellerBId,
        email: `m07.sellerB.${cleanSuffix}@example.com`,
        name: "Showroom B Owner",
        phone: "+919811001105",
      },
      {
        id: staffReadId,
        email: `m07.staffRO.${cleanSuffix}@example.com`,
        name: "Showroom A Read Staff",
        phone: null,
      },
      {
        id: staffManageId,
        email: `m07.staffRW.${cleanSuffix}@example.com`,
        name: "Showroom A Enquiry Lead",
        phone: null,
      },
      {
        id: staffUnpermittedId,
        email: `m07.staffNoPerm.${cleanSuffix}@example.com`,
        name: "Showroom A Unpermitted Manager",
        phone: null,
      },
      {
        id: adminId,
        email: `m07.admin.${cleanSuffix}@example.com`,
        name: "AURIVON Moderator",
        phone: null,
      },
    ];

    for (const u of users) {
      await db.$executeRawUnsafe(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, created_at, updated_at)
         VALUES ('${u.id}', '${u.email}', '{}', now(), now())
         ON CONFLICT (id) DO NOTHING;`
      );
      await db.profile.upsert({
        where: { id: u.id },
        update: {
          displayName: u.name,
          email: u.email,
          phone: u.phone,
          accountStatus: "active",
        },
        create: {
          id: u.id,
          displayName: u.name,
          email: u.email,
          phone: u.phone,
          accountStatus: "active",
        },
      });
    }

    await db.platformRoleAssignment.createMany({
      data: [
        { userId: adminId, roleCode: "super_admin" },
        { userId: adminId, roleCode: "moderation_admin" },
      ],
      skipDuplicates: true,
    });

    const [shopA, shopB, unverifiedShop] = await Promise.all([
      db.shop.create({
        data: {
          slug: `m07-shop-a-${cleanSuffix}`,
          displayName: `Dharampeth Heritage Jewels ${cleanSuffix}`,
          sellingStatus: "active",
          verificationStatus: "verified",
          locality: "Dharampeth, Nagpur",
        },
      }),
      db.shop.create({
        data: {
          slug: `m07-shop-b-${cleanSuffix}`,
          displayName: `Itwari Sarafa Guild ${cleanSuffix}`,
          sellingStatus: "active",
          verificationStatus: "verified",
          locality: "Itwari, Nagpur",
        },
      }),
      db.shop.create({
        data: {
          slug: `m07-shop-unverified-${cleanSuffix}`,
          displayName: `Pending Showroom ${cleanSuffix}`,
          sellingStatus: "pending",
          verificationStatus: "under_review",
          locality: "Sadar, Nagpur",
        },
      }),
    ]);

    shopAId = shopA.id;
    shopBId = shopB.id;
    unverifiedShopId = unverifiedShop.id;

    const [memA, memB, memRo, memRw, memNoPerm] = await Promise.all([
      db.shopMembership.create({
        data: { shopId: shopAId, userId: sellerAId, role: "owner", status: "active" },
      }),
      db.shopMembership.create({
        data: { shopId: shopBId, userId: sellerBId, role: "owner", status: "active" },
      }),
      db.shopMembership.create({
        data: { shopId: shopAId, userId: staffReadId, role: "staff", status: "active" },
      }),
      db.shopMembership.create({
        data: { shopId: shopAId, userId: staffManageId, role: "manager", status: "active" },
      }),
      db.shopMembership.create({
        // Note: role="manager" WITHOUT explicit enquiry/quotation permissions MUST fail closed
        data: { shopId: shopAId, userId: staffUnpermittedId, role: "manager", status: "active" },
      }),
    ]);

    staffReadMemId = memRo.id;
    staffManageMemId = memRw.id;
    staffUnpermittedMemId = memNoPerm.id;

    const perms = await db.shopPermission.findMany({
      where: {
        code: {
          in: [
            "enquiries.read",
            "enquiries.manage",
            "enquiries.assign",
            "quotations.read",
            "quotations.manage",
          ],
        },
      },
      select: { id: true, code: true },
    });

    const permMap = new Map(perms.map((p) => [p.code, p.id]));

    for (const code of ["enquiries.read", "quotations.read"]) {
      const pid = permMap.get(code);
      if (pid) {
        await db.shopMembershipPermission.create({
          data: { membershipId: staffReadMemId, permissionId: pid, grantedBy: sellerAId },
        });
      }
    }

    for (const code of [
      "enquiries.read",
      "enquiries.manage",
      "enquiries.assign",
      "quotations.read",
      "quotations.manage",
    ]) {
      const pid = permMap.get(code);
      if (pid) {
        await db.shopMembershipPermission.create({
          data: { membershipId: staffManageMemId, permissionId: pid, grantedBy: sellerAId },
        });
      }
    }

    const cats = await db.category.findMany({
      where: { isActive: true },
      orderBy: [{ taxonomyLevel: "asc" }, { sortOrder: "asc" }],
      select: { id: true, parentId: true, taxonomyLevel: true, name: true },
    });
    const rootCat = cats.find((c) => c.taxonomyLevel === "category" || c.parentId === null);
    const childCat = rootCat
      ? cats.find((c) => c.parentId === rootCat.id)
      : undefined;
    rootCategoryId = rootCat?.id ?? cats[0]?.id ?? "";
    subCategoryId = childCat?.id ?? "";

    const [pA, pDraftA, pB] = await Promise.all([
      db.product.create({
        data: {
          shopId: shopAId,
          categoryId: rootCategoryId || null,
          slug: `m07-prod-a-${cleanSuffix}`,
          title: `Kolhapuri Royal Necklace ${cleanSuffix}`,
          sku: `M07-A-${cleanSuffix}`,
          status: "active",
          availabilityStatus: "available",
          grossWeight: 32.5,
          netWeight: 30.25,
          attributes: { metal: "gold", purity: "22K (916)" },
        },
      }),
      db.product.create({
        data: {
          shopId: shopAId,
          categoryId: rootCategoryId || null,
          slug: `m07-prod-draft-${cleanSuffix}`,
          title: `Draft Hidden Ring ${cleanSuffix}`,
          sku: `M07-D-${cleanSuffix}`,
          status: "draft",
          availabilityStatus: "available",
        },
      }),
      db.product.create({
        data: {
          shopId: shopBId,
          categoryId: rootCategoryId || null,
          slug: `m07-prod-b-${cleanSuffix}`,
          title: `Itwari Jadau Choker ${cleanSuffix}`,
          sku: `M07-B-${cleanSuffix}`,
          status: "active",
          availabilityStatus: "available",
        },
      }),
    ]);

    activeProductAId = pA.id;
    draftProductAId = pDraftA.id;
    productBId = pB.id;

    // Ensure at least one valid fresh 916 gold rate exists for dynamic quotation pricing snapshots
    const existingValid916 = await db.goldRateRecord.findFirst({
      where: {
        metalType: "gold",
        purityCode: "916",
        validationStatus: "valid",
        fetchedAt: { gte: new Date(Date.now() - 12 * 3600_000) },
      },
      select: { id: true },
    });
    if (!existingValid916) {
      const rate = await db.goldRateRecord.create({
        data: {
          metalType: "gold",
          purityCode: "916",
          currency: "INR",
          providerCode: "test_m07_bullion",
          sourceType: "manual_admin",
          rateType: "SPOT",
          originalValue: 74500,
          originalUnit: "10g",
          ratePerGram: 7450,
          effectiveDate: new Date(),
          marketSessionLabel: "M07 Test Rate",
          fetchedAt: new Date(),
          validUntil: new Date(Date.now() + 24 * 3600_000),
          isManualFallback: true,
          validationStatus: "valid",
          enteredBy: adminId,
        },
      });
      createdRateId = rate.id;
    }

    const shopAMeta = {
      id: shopAId,
      slug: shopA.slug,
      displayName: shopA.displayName,
      verificationStatus: "verified",
      sellingStatus: "active",
    };

    const shopBMeta = {
      id: shopBId,
      slug: shopB.slug,
      displayName: shopB.displayName,
      verificationStatus: "verified",
      sellingStatus: "active",
    };

    customerASession = {
      user: { id: customerAId, email: users[0].email },
      profile: {
        id: customerAId,
        displayName: users[0].name,
        email: users[0].email,
        phone: users[0].phone,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };

    customerBSession = {
      user: { id: customerBId, email: users[1].email },
      profile: {
        id: customerBId,
        displayName: users[1].name,
        email: users[1].email,
        phone: users[1].phone,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };

    rateLimitCustomerSession = {
      user: { id: rateLimitCustomerId, email: users[2].email },
      profile: {
        id: rateLimitCustomerId,
        displayName: users[2].name,
        email: users[2].email,
        phone: users[2].phone,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: [],
    };

    sellerASession = {
      user: { id: sellerAId, email: users[3].email },
      profile: {
        id: sellerAId,
        displayName: users[3].name,
        email: users[3].email,
        phone: users[3].phone,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        { id: memA.id, shopId: shopAId, role: "owner", status: "active", shop: shopAMeta },
      ],
      platformRoles: [],
    };

    sellerBSession = {
      user: { id: sellerBId, email: users[4].email },
      profile: {
        id: sellerBId,
        displayName: users[4].name,
        email: users[4].email,
        phone: users[4].phone,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        { id: memB.id, shopId: shopBId, role: "owner", status: "active", shop: shopBMeta },
      ],
      platformRoles: [],
    };

    staffReadSession = {
      user: { id: staffReadId, email: users[5].email },
      profile: {
        id: staffReadId,
        displayName: users[5].name,
        email: users[5].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: staffReadMemId,
          shopId: shopAId,
          role: "staff",
          status: "active",
          shop: shopAMeta,
        },
      ],
      platformRoles: [],
    };

    staffManageSession = {
      user: { id: staffManageId, email: users[6].email },
      profile: {
        id: staffManageId,
        displayName: users[6].name,
        email: users[6].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: staffManageMemId,
          shopId: shopAId,
          role: "manager",
          status: "active",
          shop: shopAMeta,
        },
      ],
      platformRoles: [],
    };

    staffUnpermittedSession = {
      user: { id: staffUnpermittedId, email: users[7].email },
      profile: {
        id: staffUnpermittedId,
        displayName: users[7].name,
        email: users[7].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: staffUnpermittedMemId,
          shopId: shopAId,
          role: "manager",
          status: "active",
          shop: shopAMeta,
        },
      ],
      platformRoles: [],
    };

    adminSession = {
      user: { id: adminId, email: users[8].email },
      profile: {
        id: adminId,
        displayName: users[8].name,
        email: users[8].email,
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [],
      platformRoles: ["super_admin", "moderation_admin"],
    };
  });

  afterAll(async () => {
    setNotificationEmailTransport(null);

    const userIds = [
      customerAId,
      customerBId,
      rateLimitCustomerId,
      sellerAId,
      sellerBId,
      staffReadId,
      staffManageId,
      staffUnpermittedId,
      adminId,
    ];
    const shopIds = [shopAId, shopBId, unverifiedShopId].filter(Boolean);

    try {
      if (uploadedStoragePaths.length > 0) {
        const supabaseAdmin = createAdminClient();
        await supabaseAdmin.storage
          .from(PRIVATE_CUSTOM_REFERENCES_BUCKET)
          .remove(uploadedStoragePaths);
      }
    } catch {
      // Non-fatal storage cleanup
    }

    try {
      if (shopIds.length > 0) {
        await db.quotationStatusHistory.deleteMany({
          where: { quotation: { shopId: { in: shopIds } } },
        });
        await db.quotation.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.enquiryReport.deleteMany({
          where: {
            OR: [{ shopId: { in: shopIds } }, { reportedBy: { in: userIds } }],
          },
        });
        await db.enquiryInternalNote.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.enquiryStatusHistory.deleteMany({
          where: {
            OR: [
              { enquiry: { shopId: { in: shopIds } } },
              { customRequest: { customerId: { in: userIds } } },
            ],
          },
        });
        await db.enquiry.deleteMany({
          where: {
            OR: [{ shopId: { in: shopIds } }, { customerId: { in: userIds } }],
          },
        });
        await db.customRequestAttachment.deleteMany({
          where: { customerId: { in: userIds } },
        });
        await db.customJewelleryRequest.deleteMany({
          where: { customerId: { in: userIds } },
        });
        await db.notification.deleteMany({
          where: {
            OR: [
              { recipientUserId: { in: userIds } },
              { recipientShopId: { in: shopIds } },
            ],
          },
        });
        await db.notificationPreference.deleteMany({
          where: { userId: { in: userIds } },
        });
        await db.product.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shopMembershipPermission.deleteMany({
          where: { membership: { shopId: { in: shopIds } } },
        });
        await db.shopMembership.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shop.updateMany({
          where: { id: { in: shopIds } },
          data: { sellingStatus: "suspended", verificationStatus: "rejected" },
        });
      }

      if (createdRateId) {
        await db.goldRateRecord.deleteMany({ where: { id: createdRateId } });
      }

      await db.platformRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
      await db.profile.updateMany({
        where: { id: { in: userIds } },
        data: { accountStatus: "suspended" },
      });
    } catch (err) {
      console.error("Module 07 E2E cleanup warning:", err);
    }
  });

  // =========================================================================
  // SCENARIO 1: Authenticated enquiry, server customerId, shop/product gates
  // =========================================================================
  it("1. Enforces authenticated enquiry submission, server-derived customerId, and product/shop validation", async () => {
    mockSession(null);
    const anonRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: activeProductAId,
      message: "Hello, is this available?",
    });
    expect(anonRes.success).toBe(false);
    if (!anonRes.success) expect(anonRes.error.code).toBe("UNAUTHORIZED");

    // Client spoofing another userId/customerId must fail closed
    mockSession(customerASession);
    const spoofRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: activeProductAId,
      customerId: customerBId,
      message: "Trying to spoof another user identity",
    });
    expect(spoofRes.success).toBe(false);
    if (!spoofRes.success) expect(spoofRes.error.code).toBe("FORBIDDEN");

    // Unverified showroom rejection
    const unverifiedRes = await submitEnquiryAction({
      shopId: unverifiedShopId,
      message: "Can I enquire at an unverified showroom?",
    });
    expect(unverifiedRes.success).toBe(false);

    // Draft product rejection
    const draftProdRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: draftProductAId,
      message: "Trying to enquire on an unpublished draft",
    });
    expect(draftProdRes.success).toBe(false);

    // Cross-shop product mismatch rejection (Product B belongs to Shop B, NOT Shop A)
    const mismatchRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: productBId,
      message: "Trying cross-shop product association",
    });
    expect(mismatchRes.success).toBe(false);

    // Valid authenticated submission
    const validRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: activeProductAId,
      subject: "Bridal Necklace Viewing",
      message: "Please confirm making charges and showroom viewing availability.",
      enquiryType: "product_enquiry",
    });
    expect(validRes.success).toBe(true);
    if (validRes.success) {
      primaryProductEnquiryId = validRes.data.id;
      expect(validRes.data.referenceNumber).toMatch(/^ENQ-\d{8}-[A-Z0-9]{6}$/);
      expect(validRes.data.customerId).toBe(customerAId);
      expect(validRes.data.status).toBe("pending");
      expect(validRes.data.internalNotes).toBeUndefined();
      expect((validRes.data.statusHistory ?? []).length).toBeGreaterThanOrEqual(1);
    }
  });

  // =========================================================================
  // SCENARIO 2: Duplicate block, hourly rate limit & customer isolation
  // =========================================================================
  it("2. Blocks 60s duplicate submissions, enforces hourly rate limits, and isolates customers", async () => {
    mockSession(customerASession);
    const dupRes = await submitEnquiryAction({
      shopId: shopAId,
      productId: activeProductAId,
      subject: "Bridal Necklace Viewing",
      message: "Please confirm making charges and showroom viewing availability.",
      enquiryType: "product_enquiry",
    });
    expect(dupRes.success).toBe(false);
    if (!dupRes.success) {
      expect(dupRes.error.code).toBe("RATE_LIMITED");
    }

    // Customer isolation: Customer B must never see Customer A's enquiries
    mockSession(customerBSession);
    const custBList = await listCustomerEnquiriesAction();
    expect(custBList.success).toBe(true);
    if (custBList.success) {
      expect(custBList.data.some((e) => e.id === primaryProductEnquiryId)).toBe(false);
    }

    // Hourly rate limit enforcement
    const seedEnquiries = Array.from({ length: ENQUIRY_HOURLY_CUSTOMER_LIMIT }).map((_, idx) => ({
      referenceNumber: `ENQ-RL-${cleanSuffix.slice(0, 4).toUpperCase()}-${idx}`,
      shopId: shopAId,
      customerId: rateLimitCustomerId,
      customerName: "Rate Limit Tester",
      customerEmail: `m07.ratelimit.${cleanSuffix}@example.com`,
      enquiryType: "product_enquiry",
      message: `Rate limit check message number ${idx}`,
      status: "pending",
    }));
    await db.enquiry.createMany({ data: seedEnquiries });

    mockSession(rateLimitCustomerSession);
    const blockedRes = await submitEnquiryAction({
      shopId: shopAId,
      message: "This 21st enquiry inside the hour must be blocked.",
    });
    expect(blockedRes.success).toBe(false);
    if (!blockedRes.success) {
      expect(blockedRes.error.code).toBe("RATE_LIMITED");
    }
  });

  // =========================================================================
  // SCENARIO 3: Custom jewellery request linked to Module 05A taxonomy
  // =========================================================================
  it("3. Creates custom jewellery requests integrated with Module 05A taxonomy and verified showrooms", async () => {
    const opts = await getCustomRequestStudioOptionsAction();
    expect(opts.success).toBe(true);
    if (opts.success) {
      expect(opts.data.verifiedShowrooms.some((s) => s.id === shopAId)).toBe(true);
      expect(opts.data.verifiedShowrooms.some((s) => s.id === unverifiedShopId)).toBe(false);
    }

    // Invalid category ID must fail closed
    mockSession(customerASession);
    const badCat = await createCustomJewelleryRequestAction({
      shopIds: [shopAId],
      categoryId: randomUUID(),
      designDescription: "Custom kundan necklace with invalid category uuid",
      preferredContact: "phone",
      isPartial: false,
    });
    expect(badCat.success).toBe(false);

    // Valid Module 05A linked custom jewellery request (routed to Showroom A initially)
    const validCustom = await createCustomJewelleryRequestAction({
      shopIds: [shopAId],
      categoryId: rootCategoryId || null,
      subcategoryId: subCategoryId || null,
      metalPreference: "Gold (Yellow)",
      purityPreference: "22K BIS Hallmark (916)",
      stonePreference: "Natural Polki & Emerald Drops",
      designDescription:
        "Heritage Maratha-inspired bridal haar with detachable pendant and adjustable silk tassel.",
      occasion: "Bridal / Wedding",
      approxWeightGrams: 48,
      budgetMin: 350000,
      budgetMax: 475000,
      preferredContact: "phone",
      additionalRequirements: "Include BIS 916 HUID verification certificate",
      isPartial: false,
    });

    expect(validCustom.success).toBe(true);
    if (validCustom.success) {
      primaryCustomRequestId = validCustom.data.id;
      expect(validCustom.data.referenceNumber).toMatch(/^CRQ-\d{8}-[A-Z0-9]{6}$/);
      expect(validCustom.data.isPartial).toBe(false);
      expect(validCustom.data.status).toBe("submitted");
      expect(validCustom.data.linkedEnquiries.length).toBe(1);
      customRoutedEnquiryAId = validCustom.data.linkedEnquiries[0].id;
    }
  });

  // =========================================================================
  // SCENARIO 4: Partial / exploratory custom brief + cancellation
  // =========================================================================
  it("4. Supports exploratory partial bespoke briefs without numeric specs and allows customer cancellation", async () => {
    mockSession(customerASession);
    const partialRes = await createCustomJewelleryRequestAction({
      shopIds: [],
      designDescription:
        "Looking for guidance on a subtle everyday mangalsutra in lightweight gold.",
      isPartial: true,
      budgetLabel: "Flexible — need guidance",
      preferredContact: "email",
    });

    expect(partialRes.success).toBe(true);
    if (partialRes.success) {
      expect(partialRes.data.isPartial).toBe(true);
      expect(partialRes.data.linkedEnquiries.length).toBe(0);

      const cancelRes = await updateCustomerCustomRequestStatusAction(
        partialRes.data.id,
        "cancelled",
        partialRes.data.version,
        "Postponing purchase"
      );
      expect(cancelRes.success).toBe(true);
      if (cancelRes.success) {
        expect(cancelRes.data.status).toBe("cancelled");
      }
    }
  });

  // =========================================================================
  // SCENARIO 5: Multi-shop routing (1..3 showrooms, reject 4th & unverified)
  // =========================================================================
  it("5. Routes custom requests to up to 3 verified showrooms and rejects unverified or >3 targets", async () => {
    mockSession(customerASession);

    // Reject routing to > 3 showrooms at creation
    const tooManyRes = await createCustomJewelleryRequestAction({
      shopIds: [shopAId, shopBId, randomUUID(), randomUUID()],
      designDescription: "Trying to blast 4 showrooms at once",
      isPartial: false,
      preferredContact: "phone",
    });
    expect(tooManyRes.success).toBe(false);

    // Reject unverified shop routing
    const unverifiedTarget = await createCustomJewelleryRequestAction({
      shopIds: [unverifiedShopId],
      designDescription: "Routing directly to an unverified shop",
      isPartial: false,
      preferredContact: "phone",
    });
    expect(unverifiedTarget.success).toBe(false);

    // Route existing primaryCustomRequestId to Shop B as well
    const routeRes = await routeCustomRequestToShowroomsAction(primaryCustomRequestId, [shopBId]);
    expect(routeRes.success).toBe(true);
    if (routeRes.success) {
      expect(routeRes.data.linkedEnquiries.length).toBe(2);
      const shopIds = routeRes.data.linkedEnquiries.map((e) => e.shopId);
      expect(shopIds).toContain(shopAId);
      expect(shopIds).toContain(shopBId);
    }

    // Re-routing to same already-linked shop is rejected
    const dupRoute = await routeCustomRequestToShowroomsAction(primaryCustomRequestId, [shopBId]);
    expect(dupRoute.success).toBe(false);
  });

  // =========================================================================
  // SCENARIO 6: Attachment magic-byte, MIME, size <=5 MiB, and path safety
  // =========================================================================
  it("6. Rejects spoofed magic bytes, disallowed MIME types, >5 MiB uploads, and path traversal", async () => {
    const fakeJpg = validateCustomReferenceImageBuffer({
      buffer: Buffer.from("MZ\x90\x00ThisIsAnExecutableNotJpeg"),
      declaredMimeType: "image/jpeg",
      originalFileName: "payload.jpg",
    });
    expect(fakeJpg.ok).toBe(false);

    const oversized = validateCustomReferenceImageBuffer({
      buffer: Buffer.alloc(5 * 1024 * 1024 + 100, 0),
      declaredMimeType: "image/png",
      originalFileName: "huge.png",
    });
    expect(oversized.ok).toBe(false);

    const disallowedMime = validateCustomReferenceImageBuffer({
      buffer: Buffer.from(VALID_1X1_PNG_BYTES),
      declaredMimeType: "image/svg+xml",
      originalFileName: "script.svg",
    });
    expect(disallowedMime.ok).toBe(false);

    // Traversal attack against private attachment API route must fail with 400
    mockSession(customerASession);
    const req = new NextRequest("http://localhost:3000/api/engagement/attachments/../../etc/passwd");
    const traversalRes = await attachmentRouteGET(req, {
      params: Promise.resolve({ path: ["..", "..", "etc", "passwd"] }),
    });
    expect(traversalRes.status).toBe(400);
  });

  // =========================================================================
  // SCENARIO 7: Private storage bucket & fail-closed proxy authorization
  // =========================================================================
  it("7. Stores design references in private-custom-references and enforces strict fail-closed access", async () => {
    // Verify Supabase Storage bucket privacy invariant
    const supabaseAdmin = createAdminClient();
    const { data: bucketInfo, error: bucketErr } = await supabaseAdmin.storage.getBucket(
      PRIVATE_CUSTOM_REFERENCES_BUCKET
    );
    expect(bucketErr).toBeNull();
    expect(bucketInfo?.public).toBe(false);

    // Upload valid PNG attachment as owning Customer A
    mockSession(customerASession);
    const fd = new FormData();
    fd.append(
      "file",
      new File([VALID_1X1_PNG_BYTES], "kundan-sketch.png", { type: "image/png" })
    );
    fd.append("caption", "Side clasp inspiration");

    const uploadRes = await uploadCustomRequestAttachmentAction(primaryCustomRequestId, fd);
    expect(uploadRes.success).toBe(true);
    if (!uploadRes.success) return;

    activeAttachmentId = uploadRes.data.id;
    const row = await db.customRequestAttachment.findUniqueOrThrow({
      where: { id: activeAttachmentId },
    });
    activeAttachmentPath = row.storageObjectPath;
    uploadedStoragePaths.push(activeAttachmentPath);

    const pathSegments = activeAttachmentPath.split("/");
    const makeReq = () =>
      new NextRequest(`http://localhost:3000${uploadRes.data.retrievalPath}`);

    // Anonymous -> 401
    mockSession(null);
    const anonGet = await attachmentRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(anonGet.status).toBe(401);

    // Unrelated Customer B -> 403
    mockSession(customerBSession);
    const custBGet = await attachmentRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(custBGet.status).toBe(403);

    // Unpermitted Showroom A Manager -> 403 (fail-closed!)
    mockSession(staffUnpermittedSession);
    const unpermGet = await attachmentRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(unpermGet.status).toBe(403);

    // Owning Customer A -> 200
    mockSession(customerASession);
    const ownerGet = await attachmentRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(ownerGet.status).toBe(200);
    expect(ownerGet.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

    // Linked Showroom A Owner -> 200
    mockSession(sellerASession);
    const shopOwnerGet = await attachmentRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(shopOwnerGet.status).toBe(200);

    // Linked Showroom A Read Staff -> 200
    mockSession(staffReadSession);
    const readStaffGet = await attachmentRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(readStaffGet.status).toBe(200);

    // Permitted Admin -> 200
    mockSession(adminSession);
    const adminGet = await attachmentRouteGET(makeReq(), {
      params: Promise.resolve({ path: pathSegments }),
    });
    expect(adminGet.status).toBe(200);
  });

  // =========================================================================
  // SCENARIO 8: Attachment removal & cleanup + audit trail
  // =========================================================================
  it("8. Allows owning customer to remove an attachment with storage cleanup and blocks unauthorized deletion", async () => {
    // Customer B cannot delete Customer A's attachment
    mockSession(customerBSession);
    const badDel = await removeCustomRequestAttachmentAction(activeAttachmentId);
    expect(badDel.success).toBe(false);

    // Upload a disposable attachment to test clean removal (keep activeAttachmentId for UI/Admin reference)
    mockSession(customerASession);
    const fd = new FormData();
    fd.append(
      "file",
      new File([VALID_1X1_PNG_BYTES], "temp-ref.png", { type: "image/png" })
    );
    const tempUpload = await uploadCustomRequestAttachmentAction(primaryCustomRequestId, fd);
    expect(tempUpload.success).toBe(true);
    if (!tempUpload.success) return;

    const tempRow = await db.customRequestAttachment.findUniqueOrThrow({
      where: { id: tempUpload.data.id },
    });
    uploadedStoragePaths.push(tempRow.storageObjectPath);

    const removeRes = await removeCustomRequestAttachmentAction(tempRow.id);
    expect(removeRes.success).toBe(true);

    const checkRow = await db.customRequestAttachment.findUniqueOrThrow({
      where: { id: tempRow.id },
    });
    expect(checkRow.status).toBe("removed");

    // Proxy route returns 404 after removal
    const req = new NextRequest(`http://localhost:3000${tempRow.retrievalPath}`);
    const afterRemoveGet = await attachmentRouteGET(req, {
      params: Promise.resolve({ path: tempRow.storageObjectPath.split("/") }),
    });
    expect(afterRemoveGet.status).toBe(404);
  });

  // =========================================================================
  // SCENARIO 9: Seller workspace buckets, private internalNotes & RBAC
  // =========================================================================
  it("9. Enforces seller RBAC permissions, bucket counts, and strips private internal notes from customer DTOs", async () => {
    // Unpermitted Shop A manager fails closed on listing enquiries
    mockSession(staffUnpermittedSession);
    const noPermList = await listShopEnquiriesAction(shopAId);
    expect(noPermList.success).toBe(false);
    if (!noPermList.success) expect(noPermList.error.code).toBe("FORBIDDEN");

    // Read-only staff can list workspace, sees canManageEnquiries=false, and cannot mutate
    mockSession(staffReadSession);
    const roWorkspace = await listShopEnquiriesWorkspaceAction(shopAId, { bucket: "all" });
    expect(roWorkspace.success).toBe(true);
    if (roWorkspace.success) {
      expect(roWorkspace.data.capabilities.canManageEnquiries).toBe(false);
      expect(roWorkspace.data.counts.unanswered).toBeGreaterThanOrEqual(2);
    }

    const roMutate = await addEnquiryInternalNoteAction(shopAId, {
      enquiryId: primaryProductEnquiryId,
      noteBody: "Read-only staff trying to write internal note",
    });
    expect(roMutate.success).toBe(false);
    if (!roMutate.success) expect(roMutate.error.code).toBe("FORBIDDEN");

    // Permitted manage staff adds a confidential seller internal note & responds
    mockSession(staffManageSession);
    const secretInternalNote = `CONFIDENTIAL_KARIGAR_MARGIN_${cleanSuffix}`;
    const noteRes = await addEnquiryInternalNoteAction(shopAId, {
      enquiryId: primaryProductEnquiryId,
      noteBody: secretInternalNote,
    });
    expect(noteRes.success).toBe(true);

    const statusRes1 = await updateEnquiryStatusAction(
      shopAId,
      primaryProductEnquiryId,
      "in_review",
      undefined,
      1,
      "Assigned to senior appraiser"
    );
    expect(statusRes1.success).toBe(true);

    const statusRes2 = await updateEnquiryStatusAction(
      shopAId,
      primaryProductEnquiryId,
      "responded",
      "The Kolhapuri Saaj is ready for private viewing today at 4 PM.",
      2
    );
    expect(statusRes2.success).toBe(true);

    // Completed bucket count must reflect transition
    const completedWorkspace = await listShopEnquiriesWorkspaceAction(shopAId, {
      bucket: "completed",
    });
    expect(completedWorkspace.success).toBe(true);
    if (completedWorkspace.success) {
      expect(
        completedWorkspace.data.items.some((e) => e.id === primaryProductEnquiryId)
      ).toBe(true);
    }

    // STRICT INVARIANT: Customer view NEVER sees internalNotes or secret text!
    mockSession(customerASession);
    const custView = await listCustomerEnquiriesAction();
    expect(custView.success).toBe(true);
    if (custView.success) {
      const target = custView.data.find((e) => e.id === primaryProductEnquiryId);
      expect(target).toBeDefined();
      expect(target?.internalNotes).toBeUndefined();
      expect(JSON.stringify(custView.data)).not.toContain(secretInternalNote);
      expect((target?.metadata as Record<string, unknown>)?.sellerResponse).toContain(
        "ready for private viewing"
      );
    }
  });

  // =========================================================================
  // SCENARIO 10: Team assignment RBAC enforcement
  // =========================================================================
  it("10. Assigns enquiries only to active, RBAC-permitted members of the same showroom", async () => {
    mockSession(sellerASession);

    // Unpermitted member of same shop rejected
    const rejectUnperm = await assignEnquiryMemberAction(shopAId, {
      enquiryId: customRoutedEnquiryAId,
      assignedMembershipId: staffUnpermittedMemId,
    });
    expect(rejectUnperm.success).toBe(false);
    if (!rejectUnperm.success) expect(rejectUnperm.error.code).toBe("FORBIDDEN");

    // Cross-shop membership rejected
    const memB = await db.shopMembership.findFirstOrThrow({
      where: { shopId: shopBId, userId: sellerBId },
    });
    const rejectCrossShop = await assignEnquiryMemberAction(shopAId, {
      enquiryId: customRoutedEnquiryAId,
      assignedMembershipId: memB.id,
    });
    expect(rejectCrossShop.success).toBe(false);

    // Permitted Shop A member succeeds
    const assignOk = await assignEnquiryMemberAction(shopAId, {
      enquiryId: customRoutedEnquiryAId,
      assignedMembershipId: staffManageMemId,
      expectedVersion: 1,
    });
    expect(assignOk.success).toBe(true);
    if (assignOk.success) {
      expect(assignOk.data.assignedMembershipId).toBe(staffManageMemId);
      expect(assignOk.data.version).toBe(2);
    }
  });

  // =========================================================================
  // SCENARIO 11: Draft invisibility -> Issue -> Revise -> Immutability Trigger
  // =========================================================================
  it("11. Keeps drafts hidden from customers, issues rate-linked snapshots, revises versions, and enforces SQL immutability", async () => {
    mockSession(staffManageSession);

    // Save internal draft (hidden from customer)
    const draftRes = await saveDraftQuotationAction(shopAId, {
      enquiryId: customRoutedEnquiryAId,
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "45.000",
      makingChargeType: "percentage",
      makingChargeValue: "14",
      wastageType: "percentage",
      wastageValue: "2",
      stoneValue: "45000",
      otherCharges: "2500",
      otherChargesLabel: "HUID Certification & Packaging",
      validityHours: 48,
      sellerNotes: "Internal draft pricing calculation",
      proposedDesignDetails: "Draft: Detachable Maratha bridal pendant spec",
    });
    expect(draftRes.success).toBe(true);
    if (!draftRes.success) return;

    primaryDraftQuotationId = draftRes.data.id;
    quotationGroupId = draftRes.data.quotationGroupId;
    expect(draftRes.data.status).toBe("draft");

    // Customer must NOT see draft quotations!
    mockSession(customerASession);
    const custBeforeIssue = await listCustomerQuotationsAction(customRoutedEnquiryAId);
    expect(custBeforeIssue.success).toBe(true);
    if (custBeforeIssue.success) {
      expect(custBeforeIssue.data.some((q) => q.id === primaryDraftQuotationId)).toBe(false);
    }

    // Update mutable draft in-place prior to issuance
    mockSession(staffManageSession);
    const updatedDraftRes = await saveDraftQuotationAction(shopAId, {
      quotationId: primaryDraftQuotationId,
      enquiryId: customRoutedEnquiryAId,
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "48.000",
      makingChargeType: "percentage",
      makingChargeValue: "14",
      wastageType: "percentage",
      wastageValue: "2",
      stoneValue: "48000",
      otherCharges: "2500",
      otherChargesLabel: "HUID Certification & Packaging",
      validityHours: 48,
      sellerNotes: "Updated quote includes emerald drops + HUID hallmarking.",
      proposedDesignDetails: "22K yellow gold Maratha bridal haar (48g net) with emerald drops",
    });
    expect(updatedDraftRes.success).toBe(true);

    // Promote draft to immutable issued v1
    const issueRes = await issueDraftQuotationAction(shopAId, primaryDraftQuotationId);
    expect(issueRes.success).toBe(true);
    if (!issueRes.success) return;

    issuedV1QuotationId = issueRes.data.id;
    expect(issueRes.data.status).toBe("issued");
    expect(issueRes.data.versionNumber).toBe(1);
    expect(Number(issueRes.data.adjustedTotal)).toBeGreaterThan(0);

    // Verify PostgreSQL BEFORE UPDATE immutability trigger rejects direct tampering
    await expect(
      db.$executeRawUnsafe(
        `UPDATE public.quotations SET adjusted_total = 1.00 WHERE id = '${issuedV1QuotationId}';`
      )
    ).rejects.toThrow();

    // Now customer CAN see issued quotation v1
    mockSession(customerASession);
    const custAfterIssue = await listCustomerQuotationsAction(customRoutedEnquiryAId);
    expect(custAfterIssue.success).toBe(true);
    if (custAfterIssue.success) {
      expect(custAfterIssue.data.some((q) => q.id === issuedV1QuotationId)).toBe(true);
    }

    // Issue revised v2 -> supersedes v1
    mockSession(staffManageSession);
    const revRes = await reviseQuotationAction(shopAId, issuedV1QuotationId, {
      enquiryId: customRoutedEnquiryAId,
      pricingMode: "dynamic_metal",
      metalType: "gold",
      purityCode: "916",
      netMetalWeight: "46.500",
      makingChargeType: "percentage",
      makingChargeValue: "13",
      wastageType: "percentage",
      wastageValue: "2",
      stoneValue: "48000",
      otherCharges: "2500",
      validityHours: 72,
      adjustmentReason: "Revised making charge to 13% per showroom manager approval",
      sellerNotes: "Updated making charge and net weight balance.",
      proposedDesignDetails: "46.5g refined 22K gold haar with natural polki setting",
    });
    expect(revRes.success).toBe(true);
    if (!revRes.success) return;

    issuedV2QuotationId = revRes.data.id;
    expect(revRes.data.versionNumber).toBe(2);

    const v1After = await db.quotation.findUniqueOrThrow({ where: { id: issuedV1QuotationId } });
    expect(v1After.status).toBe("superseded");
    expect(v1After.supersededById).toBe(issuedV2QuotationId);
  });

  // =========================================================================
  // SCENARIO 12: Quotation withdrawal workflow
  // =========================================================================
  it("12. Supports seller withdrawal of an active quotation with audit logging", async () => {
    mockSession(sellerASession);
    const extraQuote = await issueQuotationAction(shopAId, {
      enquiryId: primaryProductEnquiryId,
      pricingMode: "custom_quote",
      metalType: "gold",
      purityCode: "916",
      makingChargeType: "flat",
      makingChargeValue: "18000",
      stoneValue: "12000",
      otherCharges: "1000",
      validityHours: 24,
      sellerNotes: "Temporary sample quote to withdraw",
    });
    expect(extraQuote.success).toBe(true);
    if (!extraQuote.success) return;

    const withdrawRes = await withdrawQuotationAction(shopAId, {
      quotationId: extraQuote.data.id,
      reason: "Customer requested alternate craftsmanship specification",
      expectedVersion: extraQuote.data.version,
    });
    expect(withdrawRes.success).toBe(true);
    if (withdrawRes.success) {
      expect(withdrawRes.data.status).toBe("withdrawn");
      expect(withdrawRes.data.withdrawnAt).not.toBeNull();
    }
  });

  // =========================================================================
  // SCENARIO 13: Quotation acceptance (NEVER auto-creates orders/payments)
  // =========================================================================
  it("13. Records customer quotation acceptance and custom request sync while creating ZERO orders", async () => {
    mockSession(customerASession);
    const qRow = await db.quotation.findUniqueOrThrow({ where: { id: issuedV2QuotationId } });
    const acceptRes = await acceptCustomerQuotationAction(
      issuedV2QuotationId,
      "Approved! Please prepare the design blueprint for showroom confirmation.",
      qRow.version
    );
    expect(acceptRes.success).toBe(true);
    if (acceptRes.success) {
      expect(acceptRes.data.status).toBe("accepted");
      expect(acceptRes.data.acceptedAt).not.toBeNull();
    }

    // Linked custom request updates cleanly to 'accepted'
    const cjrAfter = await db.customJewelleryRequest.findUniqueOrThrow({
      where: { id: primaryCustomRequestId },
    });
    expect(cjrAfter.status).toBe("accepted");

    // Strict check: ZERO order rows auto-created upon quotation acceptance
    const linkedOrders = await db.order.findMany({
      where: { quotationId: issuedV2QuotationId },
    });
    expect(linkedOrders.length).toBe(0);
  });

  // =========================================================================
  // SCENARIO 14: Customer revision request & decline workflows
  // =========================================================================
  it("14. Handles customer revision request and customer quotation decline flows", async () => {
    mockSession(sellerASession);
    const quoteForRevision = await issueQuotationAction(shopAId, {
      enquiryId: primaryProductEnquiryId,
      pricingMode: "manual_fixed",
      metalType: "gold",
      purityCode: "916",
      makingChargeType: "flat",
      makingChargeValue: "15000",
      manualAdjustedTotal: "185000",
      validityHours: 24,
      sellerNotes: "Fixed consultation quote",
    });
    expect(quoteForRevision.success).toBe(true);
    if (!quoteForRevision.success) return;

    // Customer requests revision
    mockSession(customerASession);
    const reqRev = await requestQuotationRevisionAction({
      quotationId: quoteForRevision.data.id,
      message: "Could you replace ruby drops with natural emerald beads?",
      expectedVersion: quoteForRevision.data.version,
    });
    expect(reqRev.success).toBe(true);
    if (reqRev.success) {
      expect(reqRev.data.status).toBe("revision_requested");
    }

    // Seller revises -> Customer declines
    mockSession(sellerASession);
    const revised = await reviseQuotationAction(shopAId, quoteForRevision.data.id, {
      enquiryId: primaryProductEnquiryId,
      pricingMode: "manual_fixed",
      metalType: "gold",
      purityCode: "916",
      makingChargeType: "flat",
      makingChargeValue: "15000",
      manualAdjustedTotal: "194000",
      adjustmentReason: "Includes natural emerald upgrades",
      validityHours: 24,
      sellerNotes: "Updated with Zambian emerald drops.",
    });
    expect(revised.success).toBe(true);
    if (!revised.success) return;

    mockSession(customerASession);
    const decl = await declineCustomerQuotationAction({
      quotationId: revised.data.id,
      message: "Decided on a different heirloom design.",
      expectedVersion: revised.data.version,
    });
    expect(decl.success).toBe(true);
    if (decl.success) {
      expect(decl.data.status).toBe("declined");
      expect(decl.data.declinedAt).not.toBeNull();
    }
  });

  // =========================================================================
  // SCENARIO 15: Expired quotation acceptance block & invalid state guards
  // =========================================================================
  it("15. Blocks acceptance of expired quotations and prevents invalid state transitions", async () => {
    // Cannot decline or withdraw an already accepted quotation
    mockSession(customerASession);
    const declineAccepted = await declineCustomerQuotationAction({
      quotationId: issuedV2QuotationId,
      message: "Trying to decline accepted quotation",
    });
    expect(declineAccepted.success).toBe(false);

    mockSession(sellerASession);
    const withdrawAccepted = await withdrawQuotationAction(shopAId, {
      quotationId: issuedV2QuotationId,
      reason: "Trying to withdraw accepted quotation",
    });
    expect(withdrawAccepted.success).toBe(false);

    // Create an already-expired quotation directly to validate server expiry gate
    const pastDate = new Date(Date.now() - 2 * 3600_000);
    const expiredQuote = await db.quotation.create({
      data: {
        quotationGroupId,
        quotationNumber: `QT-EXP-${cleanSuffix.slice(0, 6).toUpperCase()}`,
        versionNumber: 99,
        enquiryId: customRoutedEnquiryAId,
        customRequestId: primaryCustomRequestId,
        shopId: shopAId,
        customerId: customerAId,
        status: "issued",
        pricingMode: "custom_quote",
        currency: "INR",
        calculatedPreTax: 100000,
        calculatedTax: 3000,
        calculatedTotal: 103000,
        adjustedTotal: 103000,
        adjustmentDelta: 0,
        validityHours: 24,
        issuedAt: new Date(Date.now() - 26 * 3600_000),
        validUntil: pastDate,
        createdBy: sellerAId,
        updatedBy: sellerAId,
        version: 1,
      },
    });

    mockSession(customerASession);
    const acceptExpired = await acceptCustomerQuotationAction(expiredQuote.id, "Too late");
    expect(acceptExpired.success).toBe(false);
    if (!acceptExpired.success) {
      expect(acceptExpired.error.message.toLowerCase()).toContain("expired");
    }

    // Verify customer version history excludes drafts and includes valid versions
    const histRes = await getQuotationVersionHistoryAction(quotationGroupId);
    expect(histRes.success).toBe(true);
    if (histRes.success) {
      expect(histRes.data.every((q) => q.status !== "draft")).toBe(true);
    }
  });

  // =========================================================================
  // SCENARIO 16: Concurrent OCC race condition (Customer Accept vs Withdraw)
  // =========================================================================
  it("16. Resolves concurrent customer accept vs seller withdraw cleanly with OCC (one wins, one fails)", async () => {
    // Issue a quotation on Shop B's routed custom enquiry so seller & customer operate cleanly
    const shopBEnq = await db.enquiry.findFirstOrThrow({
      where: { shopId: shopBId, customRequestId: primaryCustomRequestId },
    });

    mockSession(sellerBSession);
    const freshQ = await issueQuotationAction(shopBId, {
      enquiryId: shopBEnq.id,
      pricingMode: "manual_fixed",
      metalType: "gold",
      purityCode: "916",
      makingChargeType: "flat",
      makingChargeValue: "10000",
      manualAdjustedTotal: "240000",
      validityHours: 24,
      sellerNotes: "Concurrent OCC race test quote",
    });
    expect(freshQ.success).toBe(true);
    if (!freshQ.success) return;

    const raceQuoteId = freshQ.data.id;
    const expectedVer = freshQ.data.version;

    // Race accept (customer A) vs withdraw (seller B) concurrently with explicit per-call session mock
    let toggle = 0;
    vi.mocked(getCurrentSession).mockImplementation(async () => {
      toggle += 1;
      return toggle % 2 === 1 ? customerASession : sellerBSession;
    });

    const [res1, res2] = await Promise.all([
      acceptCustomerQuotationAction(raceQuoteId, "Accepting race", expectedVer),
      withdrawQuotationAction(shopBId, {
        quotationId: raceQuoteId,
        reason: "Withdrawing race",
        expectedVersion: expectedVer,
      }),
    ]);

    const outcomes = [res1.success, res2.success];
    expect(outcomes.filter(Boolean).length).toBe(1);
    expect(outcomes.filter((v) => !v).length).toBe(1);
  });

  // =========================================================================
  // SCENARIO 17: Paginated search & filters across workspaces
  // =========================================================================
  it("17. Supports paginated search and filtering on customer and seller engagement workspaces", async () => {
    mockSession(customerASession);
    const [enqPage, cjrPage] = await Promise.all([
      listCustomerEnquiriesWorkspaceAction({ search: "Kolhapuri", page: 1, limit: 5 }),
      listCustomerCustomRequestsAction({ search: "Maratha", page: 1, limit: 5 }),
    ]);

    expect(enqPage.success).toBe(true);
    if (enqPage.success) {
      expect(enqPage.data.totalCount).toBeGreaterThanOrEqual(1);
      expect(enqPage.data.page).toBe(1);
    }

    expect(cjrPage.success).toBe(true);
    if (cjrPage.success) {
      expect(cjrPage.data.totalCount).toBeGreaterThanOrEqual(1);
    }

    mockSession(sellerASession);
    const shopWs = await listShopEnquiriesWorkspaceAction(shopAId, {
      bucket: "all",
      enquiryType: "custom_design",
      search: "CRQ-",
      page: 1,
      limit: 10,
    });
    expect(shopWs.success).toBe(true);
    if (shopWs.success) {
      expect(shopWs.data.totalCount).toBeGreaterThanOrEqual(1);
      expect(shopWs.data.items.every((e) => e.enquiryType === "custom_design")).toBe(true);
    }
  });

  // =========================================================================
  // SCENARIO 18: Persistent notifications, deduplication & read management
  // =========================================================================
  it("18. Persists deduplicated notifications for authorized recipients and excludes unpermitted staff", async () => {
    // Unpermitted Shop A manager receives ZERO engagement notifications
    mockSession(staffUnpermittedSession);
    const unpermNotifs = await listMyNotificationsAction({ limit: 30 });
    expect(unpermNotifs.success).toBe(true);
    if (unpermNotifs.success) {
      expect(unpermNotifs.data.totalCount).toBe(0);
    }

    // Permitted Shop A owner received new_enquiry, new_custom_request, quotation_accepted, etc.
    mockSession(sellerASession);
    const sellerNotifs = await listMyNotificationsAction({ limit: 30 });
    expect(sellerNotifs.success).toBe(true);
    if (sellerNotifs.success) {
      expect(sellerNotifs.data.totalCount).toBeGreaterThanOrEqual(2);
      const events = sellerNotifs.data.items.map((n) => n.eventType);
      expect(events).toContain("new_enquiry");
      expect(events).toContain("new_custom_request");
    }

    // Idempotency deduplication check
    const idemBase = `test_idem_${cleanSuffix}`;
    await dispatchUserNotification({
      recipientUserId: customerAId,
      recipientShopId: shopAId,
      eventType: "seller_response",
      entityType: "enquiry",
      entityId: primaryProductEnquiryId,
      title: "Idempotency Check",
      safePreview: "Safe preview text for idempotency verification.",
      targetPath: "/account",
      idempotencyBaseKey: idemBase,
    });
    await dispatchUserNotification({
      recipientUserId: customerAId,
      recipientShopId: shopAId,
      eventType: "seller_response",
      entityType: "enquiry",
      entityId: primaryProductEnquiryId,
      title: "Idempotency Check",
      safePreview: "Safe preview text for idempotency verification.",
      targetPath: "/account",
      idempotencyBaseKey: idemBase,
    });

    const dupNotifCount = await db.notification.count({
      where: {
        recipientUserId: customerAId,
        idempotencyKey: `${idemBase}:${customerAId}:in_app`,
      },
    });
    expect(dupNotifCount).toBe(1);

    // Read state tracking
    mockSession(customerASession);
    const custNotifs = await listMyNotificationsAction({ unreadOnly: true });
    expect(custNotifs.success).toBe(true);
    if (custNotifs.success && custNotifs.data.items.length > 0) {
      const firstId = custNotifs.data.items[0].id;
      const singleMark = await markNotificationReadAction(firstId);
      expect(singleMark.success).toBe(true);

      const allMark = await markAllNotificationsReadAction();
      expect(allMark.success).toBe(true);

      const afterUnread = await listMyNotificationsAction({ unreadOnly: true });
      if (afterUnread.success) {
        expect(afterUnread.data.unreadCount).toBe(0);
      }
    }
  });

  // =========================================================================
  // SCENARIO 19: Privacy-safe previews (zero message/PII/pricing leakage)
  // =========================================================================
  it("19. Guarantees notification previews never leak raw enquiry bodies, phone numbers, or pricing totals", async () => {
    const allCreatedNotifs = await db.notification.findMany({
      where: {
        recipientUserId: { in: [customerAId, sellerAId, staffManageId] },
      },
    });
    expect(allCreatedNotifs.length).toBeGreaterThan(0);

    for (const n of allCreatedNotifs) {
      const combined = `${n.title} ${n.safePreview}`;
      expect(combined).not.toContain("+919811001101"); // Customer phone PII
      expect(combined).not.toContain("CONFIDENTIAL_KARIGAR_MARGIN"); // Seller internal note
      expect(combined).not.toContain("475000"); // Custom request budget
      expect(combined).not.toContain("7450"); // Bullion rate
      expect(combined).not.toContain("Please confirm making charges"); // Raw message body
    }
  });

  // =========================================================================
  // SCENARIO 20: Notification opt-outs & injectable/unavailable email provider
  // =========================================================================
  it("20. Respects user opt-out preferences, reports honest provider_unavailable, and uses injected email transport", async () => {
    // 1. Verify default unconfigured Resend reports provider_unavailable (no fabricated sent state)
    const prevNotifs = await db.notification.findMany({
      where: { recipientUserId: customerAId, deliveryChannel: "email" },
    });
    if (!process.env.RESEND_API_KEY) {
      expect(prevNotifs.some((n) => n.deliveryStatus === "provider_unavailable")).toBe(true);
    }

    // 2. Register injectable mock email transport
    const capturedEmails: OutboundNotificationEmailPayload[] = [];
    setNotificationEmailTransport(async (payload) => {
      capturedEmails.push(payload);
      return { status: "sent", providerName: "mock_aurivon_smtp", errorMessage: null };
    });

    const sentIdem = `mock_send_${cleanSuffix}`;
    await dispatchUserNotification({
      recipientUserId: customerAId,
      recipientShopId: shopAId,
      eventType: "quotation_issued",
      entityType: "quotation",
      entityId: issuedV1QuotationId,
      title: "Quotation Update Ready",
      safePreview: "Your showroom quotation update is ready to review on AURIVON.",
      targetPath: "/account",
      idempotencyBaseKey: sentIdem,
    });

    expect(capturedEmails.length).toBe(1);
    const sentRow = await db.notification.findUniqueOrThrow({
      where: { idempotencyKey: `${sentIdem}:${customerAId}:email` },
    });
    expect(sentRow.deliveryStatus).toBe("sent");
    expect(sentRow.providerName).toBe("mock_aurivon_smtp");

    // 3. Opt-out preferences (emailEnabled = false)
    mockSession(customerASession);
    const prefGet = await getMyNotificationPreferencesAction();
    expect(prefGet.success).toBe(true);

    const prefSave = await updateMyNotificationPreferencesAction({
      inAppEnabled: true,
      emailEnabled: false,
      enquiryUpdates: true,
      customRequestUpdates: true,
      quotationUpdates: true,
    });
    expect(prefSave.success).toBe(true);

    const optOutIdem = `opt_out_${cleanSuffix}`;
    await dispatchUserNotification({
      recipientUserId: customerAId,
      recipientShopId: shopAId,
      eventType: "quotation_issued",
      entityType: "quotation",
      entityId: issuedV2QuotationId,
      title: "Opt-Out Check",
      safePreview: "Should only store in-app when email is disabled.",
      targetPath: "/account",
      idempotencyBaseKey: optOutIdem,
    });

    expect(capturedEmails.length).toBe(1); // Transport NOT called when opted out!
    const skippedEmailRow = await db.notification.findUniqueOrThrow({
      where: { idempotencyKey: `${optOutIdem}:${customerAId}:email` },
    });
    expect(skippedEmailRow.deliveryStatus).toBe("skipped_preference");
  });

  // =========================================================================
  // SCENARIO 21: Admin Engagement Governance read-only quotation chain
  // =========================================================================
  it("21. Gives platform admins read-only governance oversight of enquiries, custom requests, and quotation chains", async () => {
    // Customer/Seller blocked from admin governance actions
    mockSession(customerASession);
    const nonAdminChain = await getAdminQuotationChainAction(customRoutedEnquiryAId);
    expect(nonAdminChain.success).toBe(false);
    if (!nonAdminChain.success) expect(nonAdminChain.error.code).toBe("FORBIDDEN");

    mockSession(adminSession);
    const [adminEnqs, adminCjrs, chain] = await Promise.all([
      listAdminEngagementWorkspaceAction({ search: cleanSuffix, page: 1, limit: 10 }),
      listAdminCustomRequestsAction({ search: "Maratha", page: 1, limit: 10 }),
      getAdminQuotationChainAction(customRoutedEnquiryAId),
    ]);

    expect(adminEnqs.success).toBe(true);
    expect(adminCjrs.success).toBe(true);
    expect(chain.success).toBe(true);
    if (chain.success) {
      expect(chain.data.readOnlyGovernanceNotice.toLowerCase()).toContain("read-only");
      expect(chain.data.quotations.some((q) => q.id === issuedV1QuotationId)).toBe(true);
      expect(chain.data.quotations.some((q) => q.id === issuedV2QuotationId)).toBe(true);
    }
  });

  // =========================================================================
  // SCENARIO 22: Engagement reporting & Admin moderation review + audit log
  // =========================================================================
  it("22. Supports moderation report submission and admin resolution with immutable audit logs", async () => {
    mockSession(customerASession);
    const repRes = await submitEngagementReportAction({
      enquiryId: primaryProductEnquiryId,
      reasonCategory: "pricing_discrepancy",
      details: "Showroom did not confirm weight break-up details during follow-up.",
    });
    expect(repRes.success).toBe(true);
    if (!repRes.success) return;

    primaryReportId = repRes.data.id;

    // Customer cannot moderate their own report
    const nonAdminRev = await reviewAdminEngagementReportAction({
      reportId: primaryReportId,
      status: "resolved",
      adminNotes: "Self-approving attempt",
    });
    expect(nonAdminRev.success).toBe(false);
    if (!nonAdminRev.success) expect(nonAdminRev.error.code).toBe("FORBIDDEN");

    // Admin reviews & resolves report
    mockSession(adminSession);
    const queue = await listAdminEngagementReportsAction({ status: "open" });
    expect(queue.success).toBe(true);
    if (queue.success) {
      expect(queue.data.items.some((r) => r.id === primaryReportId)).toBe(true);
    }

    const revOk = await reviewAdminEngagementReportAction({
      reportId: primaryReportId,
      status: "resolved",
      resolutionAction: "Warning issued & showroom SLA reminded",
      adminNotes: "Reviewed enquiry timeline and advised showroom manager.",
    });
    expect(revOk.success).toBe(true);
    if (revOk.success) {
      expect(revOk.data.status).toBe("resolved");
      expect(revOk.data.reviewedBy).toBe(adminId);
    }

    const auditEntries = await db.auditLog.findMany({
      where: { entityType: "enquiry_report", entityId: primaryReportId },
      select: { action: true },
    });
    const actions = auditEntries.map((a) => a.action);
    expect(actions).toContain("engagement.report.submit");
    expect(actions).toContain("engagement.report.review");
  });

  // =========================================================================
  // SCENARIO 23: Direct PostgreSQL RLS (anon + authenticated JWT claim sub)
  // =========================================================================
  it("23. Enforces database PostgreSQL RLS across anon, customers, permitted vs unpermitted staff", async () => {
    // A. Anon role MUST be denied direct SELECT on sensitive engagement tables
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE anon;`);
        return tx.$queryRawUnsafe(`SELECT id FROM public.enquiries LIMIT 1;`);
      })
    ).rejects.toThrow();

    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE anon;`);
        return tx.$queryRawUnsafe(`SELECT id FROM public.enquiry_internal_notes LIMIT 1;`);
      })
    ).rejects.toThrow();

    // Helper for querying as authenticated Supabase user via PostgreSQL JWT settings
    async function queryAsAuthenticatedUser<T>(userId: string, sql: string): Promise<T[]> {
      return db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated;`);
        await tx.$executeRawUnsafe(
          `SELECT set_config('request.jwt.claim.sub', '${userId}', true),
                  set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true);`
        );
        return tx.$queryRawUnsafe<T[]>(sql);
      });
    }

    // B. Customer A sees own enquiry/custom request & non-draft quotations, ZERO internal notes
    const [custANotes, custAQuotations, custARequests] = await Promise.all([
      queryAsAuthenticatedUser<{ id: string }>(
        customerAId,
        `SELECT id FROM public.enquiry_internal_notes WHERE enquiry_id = '${primaryProductEnquiryId}';`
      ),
      queryAsAuthenticatedUser<{ id: string; status: string }>(
        customerAId,
        `SELECT id, status FROM public.quotations WHERE enquiry_id = '${customRoutedEnquiryAId}';`
      ),
      queryAsAuthenticatedUser<{ id: string }>(
        customerAId,
        `SELECT id FROM public.custom_jewellery_requests WHERE id = '${primaryCustomRequestId}';`
      ),
    ]);
    expect(custANotes.length).toBe(0);
    expect(custAQuotations.some((q) => q.status === "draft")).toBe(false);
    expect(custARequests.length).toBe(1);

    // C. Customer B sees ZERO of Customer A's enquiries, custom requests, attachments, notifications
    const [custBEnqs, custBCjrs, custBAtts, custBNotifs] = await Promise.all([
      queryAsAuthenticatedUser<{ id: string }>(
        customerBId,
        `SELECT id FROM public.enquiries WHERE customer_id = '${customerAId}';`
      ),
      queryAsAuthenticatedUser<{ id: string }>(
        customerBId,
        `SELECT id FROM public.custom_jewellery_requests WHERE customer_id = '${customerAId}';`
      ),
      queryAsAuthenticatedUser<{ id: string }>(
        customerBId,
        `SELECT id FROM public.custom_request_attachments WHERE custom_request_id = '${primaryCustomRequestId}';`
      ),
      queryAsAuthenticatedUser<{ id: string }>(
        customerBId,
        `SELECT id FROM public.notifications WHERE recipient_user_id = '${customerAId}';`
      ),
    ]);
    expect(custBEnqs.length).toBe(0);
    expect(custBCjrs.length).toBe(0);
    expect(custBAtts.length).toBe(0);
    expect(custBNotifs.length).toBe(0);

    // D. Unpermitted Showroom A manager sees ZERO of Shop A's enquiries, notes, or quotations
    const [unpermEnqs, unpermNotes, unpermQuotes] = await Promise.all([
      queryAsAuthenticatedUser<{ id: string }>(
        staffUnpermittedId,
        `SELECT id FROM public.enquiries WHERE shop_id = '${shopAId}';`
      ),
      queryAsAuthenticatedUser<{ id: string }>(
        staffUnpermittedId,
        `SELECT id FROM public.enquiry_internal_notes WHERE shop_id = '${shopAId}';`
      ),
      queryAsAuthenticatedUser<{ id: string }>(
        staffUnpermittedId,
        `SELECT id FROM public.quotations WHERE shop_id = '${shopAId}';`
      ),
    ]);
    expect(unpermEnqs.length).toBe(0);
    expect(unpermNotes.length).toBe(0);
    expect(unpermQuotes.length).toBe(0);

    // E. Permitted Showroom A Read Staff sees Shop A notes & attachments, ZERO of Shop B rows
    const [permNotesA, permEnqsB] = await Promise.all([
      queryAsAuthenticatedUser<{ id: string }>(
        staffReadId,
        `SELECT id FROM public.enquiry_internal_notes WHERE shop_id = '${shopAId}';`
      ),
      queryAsAuthenticatedUser<{ id: string }>(
        staffReadId,
        `SELECT id FROM public.enquiries WHERE shop_id = '${shopBId}';`
      ),
    ]);
    expect(permNotesA.length).toBeGreaterThanOrEqual(1);
    expect(permEnqsB.length).toBe(0);
  });
});
