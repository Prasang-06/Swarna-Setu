import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createClient as createSupabaseJsClient } from "@supabase/supabase-js";

// Load .env.local if not pre-injected into process.env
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

const cookieStoreMap = vi.hoisted(() => new Map<string, string>());

vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    getAll: () => Array.from(cookieStoreMap.entries()).map(([name, value]) => ({ name, value })),
    get: (name: string) => {
      const value = cookieStoreMap.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    set: (name: string, value: string, options?: { maxAge?: number }) => {
      if (!value || options?.maxAge === 0) {
        cookieStoreMap.delete(name);
      } else {
        cookieStoreMap.set(name, value);
      }
    },
    delete: (name: string) => {
      cookieStoreMap.delete(name);
    },
  })),
}));

import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  registerCustomerAction,
  signInWithPortalAction,
  signOutAction,
} from "@/actions/auth";
import { startJewellerOnboardingAction } from "@/actions/onboarding";
import { verifyShopAction } from "@/actions/admin";
import {
  getPublicShopBySlugAction,
  getSellerShopWorkspaceAction,
  removeShopBrandingImageAction,
  updateShopProfileAction,
  uploadShopBrandingImageAction,
} from "@/actions/shops";
import { createShopBranchAction } from "@/actions/branches";
import {
  MAX_ALLOWED_BRAND_MEDIA_BYTES,
  MAX_BRAND_MEDIA_BYTES,
  PUBLIC_JEWELLERY_MEDIA_BUCKET,
} from "@/lib/shops/media-validation";
import { PRIVATE_KYC_BUCKET } from "@/lib/onboarding/kyc-policy";
import { WEEK_DAY_METADATA } from "@/lib/shops/profile-schemas";

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

const VALID_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x1e, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
  0x11, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe,
  0x07, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

const hasLiveSupabase = Boolean(
  process.env.DATABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
);
const describeE2E = hasLiveSupabase ? describe : describe.skip;

describeE2E("Module 04B E2E: Storefront Profile, Operating Hours, Branding Media & Security", () => {
  const runTag = `${Date.now().toString(36)}`;
  const testPassword = "Storefront04B!2026";

  const ownerAEmail = `prof.owner.a.${runTag}@example.com`;
  const ownerBEmail = `prof.owner.b.${runTag}@example.com`;
  const delegatedStaffEmail = `prof.staff.edit.${runTag}@example.com`;
  const plainStaffEmail = `prof.staff.plain.${runTag}@example.com`;
  const customerEmail = `prof.customer.${runTag}@example.com`;
  const verAdminEmail = `prof.vadmin.${runTag}@example.com`;

  let ownerAUserId = "";
  let ownerBUserId = "";
  let delegatedStaffUserId = "";
  let plainStaffUserId = "";
  let customerUserId = "";
  let verAdminUserId = "";

  let shopAId = "";
  let shopASlug = "";
  let shopBId = "";
  let shopBSlug = "";

  const uploadedObjectPathsToCleanup: string[] = [];
  let logo1ObjectPath = "";
  let logo2ObjectPath = "";
  let banner1ObjectPath = "";

  beforeAll(async () => {
    cookieStoreMap.clear();
    const supabaseAdmin = createAdminClient();

    const createTestUser = async (email: string, name: string) => {
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: testPassword,
        email_confirm: true,
        user_metadata: { display_name: name },
      });
      if (error || !data.user) {
        throw new Error(`Bootstrap user failed for ${email}: ${error?.message || "unknown"}`);
      }
      await db.profile.upsert({
        where: { id: data.user.id },
        update: { displayName: name, email, accountStatus: "active" },
        create: { id: data.user.id, displayName: name, email, accountStatus: "active" },
      });
      return data.user.id;
    };

    delegatedStaffUserId = await createTestUser(delegatedStaffEmail, "Delegated Editor Staff");
    plainStaffUserId = await createTestUser(plainStaffEmail, "Plain Staff No Grant");
    verAdminUserId = await createTestUser(verAdminEmail, "Verification Admin 04B");

    await db.platformRoleAssignment.upsert({
      where: { userId_roleCode: { userId: verAdminUserId, roleCode: "verification_admin" } },
      update: { revokedAt: null },
      create: { userId: verAdminUserId, roleCode: "verification_admin" },
    });

    // Register Shop A (pending/submitted showroom)
    const regA = await startJewellerOnboardingAction({
      ownerName: "Meera Chitale",
      email: ownerAEmail,
      phone: "+919822334455",
      shopName: `Chitale Storefront 04B ${runTag}`,
      legalName: `Chitale Jewels Pvt Ltd ${runTag}`,
      locality: "Dharampeth, Nagpur",
      address: "18, North Bazar Road",
      password: testPassword,
      submitImmediately: true,
    });
    if (!regA.success) {
      throw new Error(`Failed Shop A bootstrap: ${regA.error.message}`);
    }
    shopAId = regA.data.shopId;
    shopASlug = regA.data.shopSlug;
    const ownerAProf = await db.profile.findFirst({ where: { email: ownerAEmail } });
    ownerAUserId = ownerAProf!.id;

    // Associate Plain Staff and Delegated Staff on Shop A
    await db.shopMembership.create({
      data: {
        shopId: shopAId,
        userId: plainStaffUserId,
        role: "staff",
        status: "active",
      },
    });

    const delegatedMembership = await db.shopMembership.create({
      data: {
        shopId: shopAId,
        userId: delegatedStaffUserId,
        role: "staff",
        status: "active",
      },
    });

    const profileEditPerm = await db.shopPermission.findUnique({
      where: { code: "shop.profile.edit" },
    });
    expect(profileEditPerm).toBeTruthy();

    await db.shopMembershipPermission.create({
      data: {
        membershipId: delegatedMembership.id,
        permissionId: profileEditPerm!.id,
        grantedBy: ownerAUserId,
      },
    });

    // Register Shop B & verify it so we have an active showroom + cross-tenant target
    await signOutAction();
    cookieStoreMap.clear();

    const regB = await startJewellerOnboardingAction({
      ownerName: "Kiran Kulkarni",
      email: ownerBEmail,
      phone: "+919822556677",
      shopName: `Kulkarni Gold House 04B ${runTag}`,
      locality: "Sarafa Bazaar",
      password: testPassword,
      submitImmediately: true,
    });
    if (!regB.success) {
      throw new Error(`Failed Shop B bootstrap: ${regB.error.message}`);
    }
    shopBId = regB.data.shopId;
    shopBSlug = regB.data.shopSlug;
    const ownerBProf = await db.profile.findFirst({ where: { email: ownerBEmail } });
    ownerBUserId = ownerBProf!.id;

    // Configure Shop B's mandatory active physical branch prior to Admin verification
    const shopBBranchRes = await createShopBranchAction(shopBId, {
      name: "Sarafa Bazaar Main Counter",
      address: "12, Bullion Market Lane",
      locality: "Sarafa Bazaar",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440002",
      contactPhone: "+919822556677",
      isPrimary: true,
    });
    expect(shopBBranchRes.success).toBe(true);

    // Verify Shop B as verification_admin
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: verAdminEmail, password: testPassword, portal: "admin" });
    const verifyRes = await verifyShopAction(shopBId, "verified", "04B E2E active shop setup");
    expect(verifyRes.success).toBe(true);

    // Seed operating hours on active Shop B via Owner B for anon SELECT test later
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerBEmail, password: testPassword, portal: "seller" });
    const shopBHoursRes = await updateShopProfileAction(shopBId, {
      operatingHours: WEEK_DAY_METADATA.map((d) => ({
        dayOfWeek: d.dayOfWeek,
        isOpen: d.dayOfWeek !== "sunday",
        openTime: d.dayOfWeek !== "sunday" ? "11:00" : null,
        closeTime: d.dayOfWeek !== "sunday" ? "20:00" : null,
      })),
    });
    expect(shopBHoursRes.success).toBe(true);

    // Register customer user
    await signOutAction();
    cookieStoreMap.clear();
    const custRes = await registerCustomerAction({
      name: "Ananya Patwardhan",
      email: customerEmail,
      phone: "+919811223344",
      password: testPassword,
    });
    expect(custRes.success).toBe(true);
    const custProf = await db.profile.findFirst({ where: { email: customerEmail } });
    customerUserId = custProf!.id;
  });

  afterAll(async () => {
    cookieStoreMap.clear();
    const supabaseAdmin = createAdminClient();

    try {
      const toRemove = Array.from(
        new Set(
          [...uploadedObjectPathsToCleanup, logo1ObjectPath, logo2ObjectPath, banner1ObjectPath].filter(
            Boolean
          )
        )
      );
      if (toRemove.length > 0) {
        await supabaseAdmin.storage.from(PUBLIC_JEWELLERY_MEDIA_BUCKET).remove(toRemove);
      }

      const shopIds = [shopAId, shopBId].filter(Boolean);
      if (shopIds.length > 0) {
        await db.shopOperatingHour.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shopOnboardingApplication.deleteMany({ where: { shopId: { in: shopIds } } });
        await db.shop.updateMany({
          where: { id: { in: shopIds } },
          data: {
            logoUrl: null,
            logoObjectPath: null,
            bannerUrl: null,
            bannerObjectPath: null,
            sellingStatus: "suspended",
            verificationStatus: "rejected",
          },
        });
      }

      const userIds = [
        ownerAUserId,
        ownerBUserId,
        delegatedStaffUserId,
        plainStaffUserId,
        customerUserId,
        verAdminUserId,
      ].filter(Boolean);
      if (userIds.length > 0) {
        await db.platformRoleAssignment.deleteMany({ where: { userId: { in: userIds } } });
        await db.profile.updateMany({
          where: { id: { in: userIds } },
          data: { accountStatus: "suspended" },
        });
        for (const uid of userIds) {
          await supabaseAdmin.auth.admin.deleteUser(uid).catch(() => {});
        }
      }
    } catch {
      // Non-fatal test cleanup
    }
  });

  it("1. Persists storefront profile + 7-day weekly hours and preserves verificationStatus, sellingStatus & slug", async () => {
    await signOutAction();
    cookieStoreMap.clear();
    const loginA = await signInWithPortalAction({
      email: ownerAEmail,
      password: testPassword,
      portal: "seller",
    });
    expect(loginA.success).toBe(true);

    // Invalid schedule (close <= open) fails validation cleanly
    const invalidHours = WEEK_DAY_METADATA.map((d) => ({
      dayOfWeek: d.dayOfWeek,
      isOpen: true,
      openTime: d.dayOfWeek === "monday" ? "20:00" : "10:30",
      closeTime: d.dayOfWeek === "monday" ? "10:00" : "20:30",
    }));
    const badHoursRes = await updateShopProfileAction(shopAId, {
      operatingHours: invalidHours,
    });
    expect(badHoursRes.success).toBe(false);
    if (!badHoursRes.success) {
      expect(badHoursRes.error.code).toBe("VALIDATION_FAILED");
    }

    // Attempting to smuggle slug or sellingStatus via strict schema fails closed
    const smuggleRes = await updateShopProfileAction(shopAId, {
      displayName: "Tamper Attempt",
      slug: "hijacked-slug",
      sellingStatus: "active",
    });
    expect(smuggleRes.success).toBe(false);

    // Valid full profile + structured 7-day schedule update succeeds
    const validHours = WEEK_DAY_METADATA.map((d) => {
      if (d.dayOfWeek === "sunday") {
        return { dayOfWeek: d.dayOfWeek, isOpen: false, openTime: null, closeTime: null };
      }
      if (d.dayOfWeek === "saturday") {
        return { dayOfWeek: d.dayOfWeek, isOpen: true, openTime: "10:30", closeTime: "21:30" };
      }
      return { dayOfWeek: d.dayOfWeek, isOpen: true, openTime: "10:30", closeTime: "20:30" };
    });

    const saveRes = await updateShopProfileAction(shopAId, {
      displayName: `Chitale Heritage Atelier ${runTag}`,
      description: "Three-generation BIS hallmarked Maharashtrian & bridal showroom in Nagpur.",
      contactPhone: "+91 98223 34455",
      contactEmail: "Care@ChitaleHeritage.in",
      locality: "Dharampeth, Nagpur",
      address: "Plot 18, WHC Road, Dharampeth",
      website: "https://chitaleheritage.example.com",
      operatingHours: validHours,
    });

    expect(saveRes.success).toBe(true);
    if (!saveRes.success) return;

    expect(saveRes.data.slug).toBe(shopASlug);
    expect(saveRes.data.verificationStatus).toBe("submitted");
    expect(saveRes.data.sellingStatus).toBe("pending");
    expect(saveRes.data.contactEmail).toBe("care@chitaleheritage.in");
    expect(saveRes.data.operatingHours).toHaveLength(7);

    // Reload from database in fresh workspace call
    const reloaded = await getSellerShopWorkspaceAction(shopAId);
    expect(reloaded.success).toBe(true);
    if (!reloaded.success) return;

    expect(reloaded.data.displayName).toBe(`Chitale Heritage Atelier ${runTag}`);
    expect(reloaded.data.description).toContain("Three-generation BIS hallmarked");
    expect(reloaded.data.contactPhone).toBe("+91 98223 34455");
    expect(reloaded.data.contactEmail).toBe("care@chitaleheritage.in");
    expect(reloaded.data.slug).toBe(shopASlug);
    expect(reloaded.data.verificationStatus).toBe("submitted");
    expect(reloaded.data.sellingStatus).toBe("pending");
    expect(reloaded.data.canEditProfile).toBe(true);

    const hours = reloaded.data.operatingHours ?? [];
    expect(hours.map((h) => h.dayOfWeek)).toEqual([
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
      "sunday",
    ]);
    expect(hours[5].openTime).toBe("10:30");
    expect(hours[5].closeTime).toBe("21:30");
    expect(hours[6].isOpen).toBe(false);
    expect(hours[6].openTime).toBeNull();
    expect(hours[6].closeTime).toBeNull();

    // Still hidden publicly because Shop A is pending
    const pubPending = await getPublicShopBySlugAction(shopASlug);
    expect(pubPending.success).toBe(false);
  });

  it("2. Supports delegated `shop.profile.edit` staff and blocks plain staff, cross-shop owners, customers & anon", async () => {
    // 2A. Delegated Staff (`role: "staff"` + explicit `shop.profile.edit`) succeeds
    await signOutAction();
    cookieStoreMap.clear();
    const loginDelegated = await signInWithPortalAction({
      email: delegatedStaffEmail,
      password: testPassword,
      portal: "seller",
    });
    expect(loginDelegated.success).toBe(true);

    const delegatedWorkspace = await getSellerShopWorkspaceAction(shopAId);
    expect(delegatedWorkspace.success).toBe(true);
    if (delegatedWorkspace.success) {
      expect(delegatedWorkspace.data.canEditProfile).toBe(true);
    }

    const delegatedUpdate = await updateShopProfileAction(shopAId, {
      contactPhone: "+91 98223 34499",
    });
    expect(delegatedUpdate.success).toBe(true);
    if (delegatedUpdate.success) {
      expect(delegatedUpdate.data.contactPhone).toBe("+91 98223 34499");
    }

    // 2B. Plain Staff (`role: "staff"`, zero grants) sees read-only & fails closed on mutations
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({
      email: plainStaffEmail,
      password: testPassword,
      portal: "seller",
    });
    const plainWorkspace = await getSellerShopWorkspaceAction(shopAId);
    expect(plainWorkspace.success).toBe(true);
    if (plainWorkspace.success) {
      expect(plainWorkspace.data.canEditProfile).toBe(false);
    }

    const plainEditAttempt = await updateShopProfileAction(shopAId, {
      description: "Plain staff hijack attempt",
    });
    expect(plainEditAttempt.success).toBe(false);
    if (!plainEditAttempt.success) expect(plainEditAttempt.error.code).toBe("FORBIDDEN");

    const plainFd = new FormData();
    plainFd.set("kind", "logo");
    plainFd.set("file", new File([VALID_PNG_BYTES], "staff.png", { type: "image/png" }));
    const plainUploadAttempt = await uploadShopBrandingImageAction(shopAId, plainFd);
    expect(plainUploadAttempt.success).toBe(false);
    if (!plainUploadAttempt.success) expect(plainUploadAttempt.error.code).toBe("FORBIDDEN");

    const plainRemoveAttempt = await removeShopBrandingImageAction(shopAId, "logo");
    expect(plainRemoveAttempt.success).toBe(false);
    if (!plainRemoveAttempt.success) expect(plainRemoveAttempt.error.code).toBe("FORBIDDEN");

    // 2C. Cross-shop Owner B fails closed on Shop A
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({
      email: ownerBEmail,
      password: testPassword,
      portal: "seller",
    });
    const crossUpdate = await updateShopProfileAction(shopAId, { displayName: "Hijacked by Shop B" });
    expect(crossUpdate.success).toBe(false);

    const crossUploadFd = new FormData();
    crossUploadFd.set("kind", "logo");
    crossUploadFd.set("file", new File([VALID_PNG_BYTES], "cross.png", { type: "image/png" }));
    const crossUpload = await uploadShopBrandingImageAction(shopAId, crossUploadFd);
    expect(crossUpload.success).toBe(false);

    // 2D. Customer fails closed on Shop A
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({
      email: customerEmail,
      password: testPassword,
      portal: "customer",
    });
    const custUpdate = await updateShopProfileAction(shopAId, { displayName: "Customer Hijack" });
    expect(custUpdate.success).toBe(false);

    // 2E. Unauthenticated caller fails closed
    await signOutAction();
    cookieStoreMap.clear();
    const anonUpdate = await updateShopProfileAction(shopAId, { displayName: "Anon Hijack" });
    expect(anonUpdate.success).toBe(false);
    if (!anonUpdate.success) expect(anonUpdate.error.code).toBe("UNAUTHORIZED");
  });

  it("3. Enforces bucket separation, < 5 MB & magic-byte validation, HTTP public URL delivery, replacement cleanup & Storage RLS", async () => {
    const supabaseAdmin = createAdminClient();

    // Verify public-jewellery-media vs private-kyc-documents separation
    const [{ data: brandBucket }, { data: kycBucket }] = await Promise.all([
      supabaseAdmin.storage.getBucket(PUBLIC_JEWELLERY_MEDIA_BUCKET),
      supabaseAdmin.storage.getBucket(PRIVATE_KYC_BUCKET),
    ]);
    expect(brandBucket?.public).toBe(true);
    expect(brandBucket?.file_size_limit).toBe(MAX_ALLOWED_BRAND_MEDIA_BYTES);
    expect(kycBucket?.public).toBe(false);

    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({
      email: ownerAEmail,
      password: testPassword,
      portal: "seller",
    });

    // Reject exact 5 MB (5 * 1024 * 1024) upload
    const fiveMbBuf = Buffer.alloc(MAX_BRAND_MEDIA_BYTES, 0);
    VALID_PNG_BYTES.copy(fiveMbBuf, 0);
    const largeFd = new FormData();
    largeFd.set("kind", "logo");
    largeFd.set("file", new File([fiveMbBuf], "exact-5mb.png", { type: "image/png" }));
    const largeRes = await uploadShopBrandingImageAction(shopAId, largeFd);
    expect(largeRes.success).toBe(false);
    if (!largeRes.success) {
      expect(largeRes.error.code).toBe("VALIDATION_FAILED");
      expect(largeRes.error.message).toMatch(/strictly below 5 MB/i);
    }

    // Reject spoofed SVG renamed to .png
    const spoofFd = new FormData();
    spoofFd.set("kind", "banner");
    spoofFd.set(
      "file",
      new File([Buffer.from("<svg><script>alert(1)</script></svg>")], "evil.png", {
        type: "image/png",
      })
    );
    const spoofRes = await uploadShopBrandingImageAction(shopAId, spoofFd);
    expect(spoofRes.success).toBe(false);
    if (!spoofRes.success) {
      expect(spoofRes.error.code).toBe("VALIDATION_FAILED");
    }

    // Upload Logo 1 (PNG)
    const logo1Fd = new FormData();
    logo1Fd.set("kind", "logo");
    logo1Fd.set("file", new File([VALID_PNG_BYTES], "chitale-logo-1.png", { type: "image/png" }));
    const logo1Res = await uploadShopBrandingImageAction(shopAId, logo1Fd);
    expect(logo1Res.success).toBe(true);
    if (!logo1Res.success) return;

    const shopRow1 = await db.shop.findUnique({ where: { id: shopAId } });
    expect(shopRow1?.logoObjectPath).toBeTruthy();
    expect(shopRow1?.logoObjectPath?.startsWith(`shops/${shopAId}/branding/logo-`)).toBe(true);
    logo1ObjectPath = shopRow1!.logoObjectPath!;
    uploadedObjectPathsToCleanup.push(logo1ObjectPath);

    expect(logo1Res.data.publicUrl).toContain(PUBLIC_JEWELLERY_MEDIA_BUCKET);
    const logo1HttpRes = await fetch(logo1Res.data.publicUrl!);
    expect(logo1HttpRes.status).toBe(200);
    expect(Buffer.from(await logo1HttpRes.arrayBuffer())).toEqual(VALID_PNG_BYTES);

    // Upload Banner 1 (JPEG)
    const bannerFd = new FormData();
    bannerFd.set("kind", "banner");
    bannerFd.set("file", new File([VALID_JPEG_BYTES], "chitale-banner.jpg", { type: "image/jpeg" }));
    const bannerRes = await uploadShopBrandingImageAction(shopAId, bannerFd);
    expect(bannerRes.success).toBe(true);
    if (!bannerRes.success) return;

    const shopRow2 = await db.shop.findUnique({ where: { id: shopAId } });
    expect(shopRow2?.bannerObjectPath?.startsWith(`shops/${shopAId}/branding/banner-`)).toBe(true);
    banner1ObjectPath = shopRow2!.bannerObjectPath!;
    uploadedObjectPathsToCleanup.push(banner1ObjectPath);

    const bannerHttpRes = await fetch(bannerRes.data.publicUrl!);
    expect(bannerHttpRes.status).toBe(200);

    // Replace Logo 1 with Logo 2 (WebP) -> old Logo 1 storage object MUST be removed
    const logo2Fd = new FormData();
    logo2Fd.set("kind", "logo");
    logo2Fd.set("file", new File([VALID_WEBP_BYTES], "chitale-logo-2.webp", { type: "image/webp" }));
    const logo2Res = await uploadShopBrandingImageAction(shopAId, logo2Fd);
    expect(logo2Res.success).toBe(true);
    if (!logo2Res.success) return;

    const shopRow3 = await db.shop.findUnique({ where: { id: shopAId } });
    expect(shopRow3?.logoObjectPath).toBeTruthy();
    expect(shopRow3?.logoObjectPath).not.toBe(logo1ObjectPath);
    logo2ObjectPath = shopRow3!.logoObjectPath!;
    uploadedObjectPathsToCleanup.push(logo2ObjectPath);

    const oldDownload = await supabaseAdmin.storage
      .from(PUBLIC_JEWELLERY_MEDIA_BUCKET)
      .download(logo1ObjectPath);
    expect(oldDownload.error).toBeTruthy();

    const logo2HttpRes = await fetch(logo2Res.data.publicUrl!);
    expect(logo2HttpRes.status).toBe(200);

    // Remove Banner 1 cleanly
    const removeBanner = await removeShopBrandingImageAction(shopAId, "banner");
    expect(removeBanner.success).toBe(true);
    if (removeBanner.success) {
      expect(removeBanner.data.publicUrl).toBeNull();
      expect(removeBanner.data.shop.bannerUrl).toBeNull();
    }
    const shopRowAfterRemove = await db.shop.findUnique({ where: { id: shopAId } });
    expect(shopRowAfterRemove?.bannerUrl).toBeNull();
    expect(shopRowAfterRemove?.bannerObjectPath).toBeNull();

    const removedBannerDownload = await supabaseAdmin.storage
      .from(PUBLIC_JEWELLERY_MEDIA_BUCKET)
      .download(banner1ObjectPath);
    expect(removedBannerDownload.error).toBeTruthy();

    // Direct Supabase client Storage RLS guard: signed-in Owner A MUST NOT upload into Shop B prefix directly
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
    if (supabaseAnonKey) {
      const clientA = createSupabaseJsClient(supabaseUrl, supabaseAnonKey);
      const { error: signInErr } = await clientA.auth.signInWithPassword({
        email: ownerAEmail,
        password: testPassword,
      });
      expect(signInErr).toBeNull();

      const directCrossUpload = await clientA.storage
        .from(PUBLIC_JEWELLERY_MEDIA_BUCKET)
        .upload(`shops/${shopBId}/branding/logo-forged1234.png`, VALID_PNG_BYTES, {
          contentType: "image/png",
        });
      expect(directCrossUpload.error).toBeTruthy();

      const directCrossDelete = await clientA.storage
        .from(PUBLIC_JEWELLERY_MEDIA_BUCKET)
        .remove([logo2ObjectPath]);
      // Zero client delete policies on storage.objects; even Owner A cannot delete directly bypassing Server Actions
      expect(directCrossDelete.data?.length ?? 0).toBe(0);

      const stillPublicRes = await fetch(logo2Res.data.publicUrl!);
      expect(stillPublicRes.status).toBe(200);
    }

    // Active Shop B public endpoint includes operatingHours cleanly
    const pubB = await getPublicShopBySlugAction(shopBSlug);
    expect(pubB.success).toBe(true);
    if (pubB.success) {
      expect(pubB.data.operatingHours).toHaveLength(7);
      expect(pubB.data.operatingHours?.[0].openTime).toBe("11:00");
      expect(pubB.data.operatingHours?.[6].isOpen).toBe(false);
    }
  });

  it("4. Enforces PostgreSQL RLS, REVOKE, and trigger tampering protection on direct SQL clients", async () => {
    // 4A. Direct SQL INSERT on shop_operating_hours as authenticated fails (REVOKE)
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
        await tx.$executeRawUnsafe(
          `INSERT INTO public.shop_operating_hours (shop_id, day_of_week, day_order, is_open, open_time, close_time)
           VALUES ('${shopAId}', 'monday', 1, true, '09:00', '21:00');`
        );
      })
    ).rejects.toThrow(/permission denied/i);

    // 4B. Plain Shop A staff without `shop.profile.edit` updates 0 rows on `public.shops` via RLS
    const plainStaffUpdatedRows = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claim.sub', '${plainStaffUserId}', true);`
      );
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${plainStaffUserId}","role":"authenticated"}', true);`
      );
      return tx.$executeRawUnsafe(
        `UPDATE public.shops SET description = 'Direct RLS bypass' WHERE id = '${shopAId}';`
      );
    });
    expect(plainStaffUpdatedRows).toBe(0);

    // 4C. Cross-tenant Owner B updates 0 rows on Shop A via RLS
    const crossTenantUpdatedRows = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claim.sub', '${ownerBUserId}', true);`
      );
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${ownerBUserId}","role":"authenticated"}', true);`
      );
      return tx.$executeRawUnsafe(
        `UPDATE public.shops SET description = 'Cross-shop bypass' WHERE id = '${shopAId}';`
      );
    });
    expect(crossTenantUpdatedRows).toBe(0);

    // 4D. Owner A attempting direct slug or status mutation in SQL triggers SECURITY INVOKER exception
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
        await tx.$executeRawUnsafe(
          `SELECT set_config('request.jwt.claim.sub', '${ownerAUserId}', true);`
        );
        await tx.$executeRawUnsafe(
          `SELECT set_config('request.jwt.claims', '{"sub":"${ownerAUserId}","role":"authenticated"}', true);`
        );
        await tx.$executeRawUnsafe(
          `UPDATE public.shops SET slug = 'tampered-slug-04b' WHERE id = '${shopAId}';`
        );
      })
    ).rejects.toThrow(/forbidden/i);

    // 4E. Pending Shop A operating hours are hidden from anon SELECT, while active Shop B hours are visible
    const anonCounts = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE anon;");
      const pendingRows = await tx.$queryRawUnsafe<Array<{ count: string }>>(
        `SELECT count(*)::text AS count FROM public.shop_operating_hours WHERE shop_id = '${shopAId}';`
      );
      const activeRows = await tx.$queryRawUnsafe<Array<{ count: string }>>(
        `SELECT count(*)::text AS count FROM public.shop_operating_hours WHERE shop_id = '${shopBId}';`
      );
      return {
        pendingCount: Number(pendingRows[0]?.count ?? 0),
        activeCount: Number(activeRows[0]?.count ?? 0),
      };
    });
    expect(anonCounts.pendingCount).toBe(0);
    expect(anonCounts.activeCount).toBe(7);
  });
});
