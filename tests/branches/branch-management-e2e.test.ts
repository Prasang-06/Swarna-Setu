import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";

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
  headers: async () => new Headers(),
}));

import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { registerCustomerAction, signInWithPortalAction, signOutAction } from "@/actions/auth";
import { startJewellerOnboardingAction } from "@/actions/onboarding";
import { verifyShopAction } from "@/actions/admin";
import {
  createShopBranchAction,
  deleteShopBranchAction,
  getShopBranchesWorkspaceAction,
  setPrimaryShopBranchAction,
  setShopBranchStatusAction,
  updateShopBranchAction,
} from "@/actions/branches";

const hasLiveEnv = Boolean(
  process.env.DATABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
);
const describeLive = hasLiveEnv ? describe : describe.skip;

describeLive("Module 04C E2E: Physical Branch & Collection Counter Management", () => {
  const runTag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const testPassword = "Aurivon!BranchTest#2026";

  const ownerAEmail = `br.owner_a.${runTag}@example.com`;
  const ownerBEmail = `br.owner_b.${runTag}@example.com`;
  const delegatedStaffEmail = `br.delegated.${runTag}@example.com`;
  const plainStaffEmail = `br.plainstaff.${runTag}@example.com`;
  const customerEmail = `br.cust.${runTag}@example.com`;
  const verAdminEmail = `br.veradmin.${runTag}@example.com`;

  let ownerAUserId = "";
  let ownerBUserId = "";
  let delegatedStaffUserId = "";
  let plainStaffUserId = "";
  let customerUserId = "";
  let verAdminUserId = "";

  let shopAId = "";
  let shopBId = "";
  let branch1Id = "";
  let branch2Id = "";
  const tempHistoryTableName = `temp_hist_orders_04c_${runTag.replace(/[^a-z0-9_]/gi, "_")}`;

  async function createAuthUser(email: string, name: string): Promise<string> {
    const supabaseAdmin = createAdminClient();
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: testPassword,
      email_confirm: true,
      user_metadata: { display_name: name },
    });
    if (error || !data.user) {
      throw new Error(`Failed creating test auth user (${email}): ${error?.message}`);
    }
    await db.profile.upsert({
      where: { id: data.user.id },
      update: { displayName: name, email, accountStatus: "active" },
      create: { id: data.user.id, displayName: name, email, accountStatus: "active" },
    });
    return data.user.id;
  }

  beforeAll(async () => {
    delegatedStaffUserId = await createAuthUser(delegatedStaffEmail, "Delegated Branch Manager");
    plainStaffUserId = await createAuthUser(plainStaffEmail, "Plain Staff Member");
    verAdminUserId = await createAuthUser(verAdminEmail, "Verification Admin 04C");

    await db.platformRoleAssignment.upsert({
      where: { userId_roleCode: { userId: verAdminUserId, roleCode: "verification_admin" } },
      update: { revokedAt: null },
      create: { userId: verAdminUserId, roleCode: "verification_admin" },
    });

    // Register Shop A (submitted, pending)
    const regA = await startJewellerOnboardingAction({
      ownerName: "Meera Deshmukh",
      email: ownerAEmail,
      phone: "+919822334401",
      shopName: `Deshmukh Heritage 04C ${runTag}`,
      locality: "Dharampeth, Nagpur",
      address: "18, West High Court Road",
      password: testPassword,
      submitImmediately: true,
    });
    if (!regA.success) {
      throw new Error(`Shop A onboarding bootstrap failed: ${regA.error.message}`);
    }
    shopAId = regA.data.shopId;
    const ownerAMem = await db.shopMembership.findFirst({
      where: { shopId: shopAId, role: "owner" },
      select: { userId: true },
    });
    ownerAUserId = ownerAMem!.userId;

    // Plain staff without branch.manage
    await db.shopMembership.create({
      data: {
        shopId: shopAId,
        userId: plainStaffUserId,
        role: "staff",
        status: "active",
      },
    });

    // Delegated staff WITH explicit `branch.manage` grant
    const delegatedMem = await db.shopMembership.create({
      data: {
        shopId: shopAId,
        userId: delegatedStaffUserId,
        role: "staff",
        status: "active",
      },
    });
    const branchManagePerm = await db.shopPermission.findUnique({
      where: { code: "branch.manage" },
    });
    expect(branchManagePerm).toBeTruthy();

    await db.shopMembershipPermission.create({
      data: {
        membershipId: delegatedMem.id,
        permissionId: branchManagePerm!.id,
        grantedBy: ownerAUserId,
      },
    });

    // Register unrelated Shop B
    await signOutAction();
    cookieStoreMap.clear();
    const regB = await startJewellerOnboardingAction({
      ownerName: "Vikram Kulkarni",
      email: ownerBEmail,
      phone: "+919822556602",
      shopName: `Kulkarni Gold 04C ${runTag}`,
      locality: "Itwari, Nagpur",
      password: testPassword,
      submitImmediately: true,
    });
    if (!regB.success) {
      throw new Error(`Shop B onboarding bootstrap failed: ${regB.error.message}`);
    }
    shopBId = regB.data.shopId;
    const ownerBMem = await db.shopMembership.findFirst({
      where: { shopId: shopBId, role: "owner" },
      select: { userId: true },
    });
    ownerBUserId = ownerBMem!.userId;

    // Register Customer C
    await signOutAction();
    cookieStoreMap.clear();
    const custRes = await registerCustomerAction({
      name: "Aditi Joshi",
      email: customerEmail,
      phone: "+919811002203",
      password: testPassword,
    });
    expect(custRes.success).toBe(true);
    const custProf = await db.profile.findFirst({ where: { email: customerEmail } });
    customerUserId = custProf!.id;
  });

  afterAll(async () => {
    try {
      await db.$executeRawUnsafe(`DROP TABLE IF EXISTS public."${tempHistoryTableName}";`);
    } catch {
      // ignore
    }

    const supabaseAdmin = createAdminClient();
    try {
      const shopIds = [shopAId, shopBId].filter(Boolean);
      if (shopIds.length > 0) {
        await db.shop.updateMany({
          where: { id: { in: shopIds } },
          data: { sellingStatus: "suspended", verificationStatus: "rejected" },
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
      // ignore
    }
  });

  it("1. Blocks admin verification/activation when showroom has 0 active branches without auto-activating from branch actions", async () => {
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: verAdminEmail, password: testPassword, portal: "admin" });

    const verifyWithoutBranch = await verifyShopAction(
      shopAId,
      "verified",
      "Attempt verifying branchless showroom"
    );
    expect(verifyWithoutBranch.success).toBe(false);
    if (!verifyWithoutBranch.success) {
      expect(verifyWithoutBranch.error.code).toBe("VALIDATION_FAILED");
      expect(verifyWithoutBranch.error.message).toMatch(/active physical showroom branch/i);
    }

    const shopAAfterBlocked = await db.shop.findUnique({ where: { id: shopAId } });
    expect(shopAAfterBlocked?.verificationStatus).toBe("submitted");
    expect(shopAAfterBlocked?.sellingStatus).toBe("pending");
  });

  it("2. Owner creates physical branch with GPS & collection instructions without auto-activating showroom; admin verification succeeds once active branch exists", async () => {
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerAEmail, password: testPassword, portal: "seller" });

    const createRes = await createShopBranchAction(shopAId, {
      name: "Dharampeth Flagship Counter",
      address: "18, West High Court Road, Near Laxmi Bhavan Square",
      locality: "Dharampeth",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440010",
      latitude: 21.14242,
      longitude: 79.05964,
      contactPhone: "+91 712 2554433",
      collectionInstructions:
        "Ground floor Heritage Collection Desk. Carry valid government photo ID.",
      isPrimary: true,
    });

    expect(createRes.success).toBe(true);
    if (!createRes.success) return;

    branch1Id = createRes.data.branch.id;
    expect(createRes.data.branch.isPrimary).toBe(true);
    expect(createRes.data.branch.status).toBe("active");
    expect(createRes.data.branch.pincode).toBe("440010");
    expect(createRes.data.branch.latitude).toBe(21.14242);
    expect(createRes.data.eligibility.eligible).toBe(true);
    expect(createRes.data.eligibility.activeBranchCount).toBe(1);

    // CRITICAL: Branch creation MUST NOT auto-verify or auto-activate showroom
    const shopANotAutoActivated = await db.shop.findUnique({ where: { id: shopAId } });
    expect(shopANotAutoActivated?.verificationStatus).toBe("submitted");
    expect(shopANotAutoActivated?.sellingStatus).toBe("pending");

    // Reload directly from PostgreSQL workspace query
    const reloaded = await getShopBranchesWorkspaceAction(shopAId);
    expect(reloaded.success).toBe(true);
    if (reloaded.success) {
      expect(reloaded.data.branches).toHaveLength(1);
      expect(reloaded.data.branches[0].city).toBe("Nagpur");
      expect(reloaded.data.branches[0].collectionInstructions).toContain("Heritage Collection Desk");
      expect(reloaded.data.canManageBranches).toBe(true);
    }

    // While still pending, deactivating sole branch reduces eligibility to false -> blocks verification
    const tempDeactivate = await setShopBranchStatusAction(shopAId, branch1Id, {
      isActive: false,
      reason: "Testing pre-activation deactivation",
    });
    expect(tempDeactivate.success).toBe(true);
    if (tempDeactivate.success) {
      expect(tempDeactivate.data.eligibility.eligible).toBe(false);
    }

    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: verAdminEmail, password: testPassword, portal: "admin" });
    const verifyWhileInactive = await verifyShopAction(
      shopAId,
      "verified",
      "Attempt verify while only branch is inactive"
    );
    expect(verifyWhileInactive.success).toBe(false);

    // Owner reactivates branch -> now Admin verification succeeds cleanly!
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerAEmail, password: testPassword, portal: "seller" });
    const reactivateRes = await setShopBranchStatusAction(shopAId, branch1Id, { isActive: true });
    expect(reactivateRes.success).toBe(true);
    if (reactivateRes.success) {
      expect(reactivateRes.data.branch.isPrimary).toBe(true);
      expect(reactivateRes.data.eligibility.eligible).toBe(true);
    }

    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: verAdminEmail, password: testPassword, portal: "admin" });
    const verifyRes = await verifyShopAction(
      shopAId,
      "verified",
      "Verified after active flagship branch configured"
    );
    expect(verifyRes.success).toBe(true);
    if (verifyRes.success) {
      expect(verifyRes.data.sellingStatus).toBe("active");
    }
  });

  it("3. Prevents deactivating last active branch on active/verified showroom and supports multi-branch update & primary swap by `branch.manage` staff", async () => {
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerAEmail, password: testPassword, portal: "seller" });

    // Last active branch on verified active Shop A cannot be deactivated
    const blockedDeactivate = await setShopBranchStatusAction(shopAId, branch1Id, {
      isActive: false,
    });
    expect(blockedDeactivate.success).toBe(false);
    if (!blockedDeactivate.success) {
      expect(blockedDeactivate.error.code).toBe("CONFLICT");
      expect(blockedDeactivate.error.message).toMatch(/at least one active physical branch/i);
    }

    // DB trigger ALSO enforces the last-active-branch invariant against raw SQL deactivation
    await expect(
      db.$executeRawUnsafe(
        `UPDATE public.shop_branches SET status = 'inactive', is_primary = false WHERE id = '${branch1Id}';`
      )
    ).rejects.toThrow(/last active branch/i);

    // Delegated staff WITH explicit `branch.manage` grant can create & manage second branch
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({
      email: delegatedStaffEmail,
      password: testPassword,
      portal: "seller",
    });

    const staffWorkspace = await getShopBranchesWorkspaceAction(shopAId);
    expect(staffWorkspace.success).toBe(true);
    if (staffWorkspace.success) {
      expect(staffWorkspace.data.canManageBranches).toBe(true);
    }

    const createSecondRes = await createShopBranchAction(shopAId, {
      name: "Itwari Bullion Counter",
      address: "Sarafa Bazaar Road, Building 7",
      locality: "Itwari",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440002",
      contactPhone: "+91 712 2765432",
      collectionInstructions: "First floor bullion reception desk.",
      isPrimary: false,
    });
    expect(createSecondRes.success).toBe(true);
    if (!createSecondRes.success) return;
    branch2Id = createSecondRes.data.branch.id;
    expect(createSecondRes.data.branch.isPrimary).toBe(false);
    expect(createSecondRes.data.eligibility.activeBranchCount).toBe(2);

    // Delegated staff updates Branch 2 and sets it as primary
    const updateRes = await updateShopBranchAction(shopAId, branch2Id, {
      name: "Itwari Heritage Collection Counter",
      pincode: "440002",
      latitude: 21.1502,
      longitude: 79.1068,
    });
    expect(updateRes.success).toBe(true);
    if (updateRes.success) {
      expect(updateRes.data.branch.name).toBe("Itwari Heritage Collection Counter");
      expect(updateRes.data.branch.latitude).toBe(21.1502);
    }

    const primarySwapRes = await setPrimaryShopBranchAction(shopAId, branch2Id);
    expect(primarySwapRes.success).toBe(true);
    if (primarySwapRes.success) {
      expect(primarySwapRes.data.branch.isPrimary).toBe(true);
    }

    // Deactivating Branch 2 succeeds now (Branch 1 remains active and auto-promotes back to primary!)
    const deactivateSecond = await setShopBranchStatusAction(shopAId, branch2Id, {
      isActive: false,
      reason: "Temporary showroom wing refurbishment",
    });
    expect(deactivateSecond.success).toBe(true);
    if (deactivateSecond.success) {
      expect(deactivateSecond.data.branch.status).toBe("inactive");
      expect(deactivateSecond.data.branch.isPrimary).toBe(false);
      expect(deactivateSecond.data.eligibility.activeBranchCount).toBe(1);
      expect(deactivateSecond.data.eligibility.hasPrimaryActiveBranch).toBe(true);
    }

    const branch1Reloaded = await db.shopBranch.findUnique({ where: { id: branch1Id } });
    expect(branch1Reloaded?.isPrimary).toBe(true);
    expect(branch1Reloaded?.status).toBe("active");

    // Verify immutable audit logs recorded create, update, activate, deactivate
    const auditActions = await db.auditLog.findMany({
      where: { shopId: shopAId, entityType: "shop_branch" },
      select: { action: true },
    });
    const actionsSet = new Set(auditActions.map((a) => a.action));
    expect(actionsSet.has("branch.create")).toBe(true);
    expect(actionsSet.has("branch.update")).toBe(true);
    expect(actionsSet.has("branch.deactivate")).toBe(true);
    expect(actionsSet.has("branch.activate")).toBe(true);
  });

  it("4. Blocks plain staff without `branch.manage`, cross-shop owners, customers, and anonymous direct SQL mutations/reads", async () => {
    // Plain staff without `branch.manage` -> read workspace allowed (`canManageBranches: false`), all mutations denied
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: plainStaffEmail, password: testPassword, portal: "seller" });

    const plainWs = await getShopBranchesWorkspaceAction(shopAId);
    expect(plainWs.success).toBe(true);
    if (plainWs.success) {
      expect(plainWs.data.canManageBranches).toBe(false);
    }

    const plainCreate = await createShopBranchAction(shopAId, {
      name: "Unauthorized Staff Counter",
      address: "Some street 123",
      locality: "Sadar",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440001",
      contactPhone: "+919822112233",
    });
    expect(plainCreate.success).toBe(false);
    if (!plainCreate.success) expect(plainCreate.error.code).toBe("FORBIDDEN");

    const plainUpdate = await updateShopBranchAction(shopAId, branch1Id, { name: "Hacked Name" });
    expect(plainUpdate.success).toBe(false);
    if (!plainUpdate.success) expect(plainUpdate.error.code).toBe("FORBIDDEN");

    const plainToggle = await setShopBranchStatusAction(shopAId, branch2Id, { isActive: true });
    expect(plainToggle.success).toBe(false);
    if (!plainToggle.success) expect(plainToggle.error.code).toBe("FORBIDDEN");

    // Cross-shop Owner B -> denied from reading or mutating Shop A, or tampering via Shop B ID + Branch A ID
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerBEmail, password: testPassword, portal: "seller" });

    const crossRead = await getShopBranchesWorkspaceAction(shopAId);
    expect(crossRead.success).toBe(false);
    if (!crossRead.success) expect(crossRead.error.code).toBe("CROSS_TENANT_VIOLATION");

    const crossUpdateWrongId = await updateShopBranchAction(shopBId, branch1Id, {
      name: "Cross-tenant hijack",
    });
    expect(crossUpdateWrongId.success).toBe(false);
    if (!crossUpdateWrongId.success) expect(crossUpdateWrongId.error.code).toBe("NOT_FOUND");

    // Customer -> denied
    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: customerEmail, password: testPassword, portal: "customer" });
    const custWs = await getShopBranchesWorkspaceAction(shopAId);
    expect(custWs.success).toBe(false);
    if (!custWs.success) expect(custWs.error.code).toBe("CROSS_TENANT_VIOLATION");

    // Direct PostgreSQL RLS & REVOKE verification:
    // a) `anon` SELECT denied
    await expect(
      (async () => {
        await db.$executeRawUnsafe("SET ROLE anon;");
        try {
          await db.$executeRawUnsafe("SELECT id FROM public.shop_branches LIMIT 1;");
        } finally {
          await db.$executeRawUnsafe("RESET ROLE;");
        }
      })()
    ).rejects.toThrow(/permission denied/i);

    // b) `authenticated` INSERT / UPDATE / DELETE denied
    await expect(
      (async () => {
        await db.$executeRawUnsafe("SET ROLE authenticated;");
        try {
          await db.$executeRawUnsafe(
            `UPDATE public.shop_branches SET name = 'Tampered Directly' WHERE id = '${branch1Id}';`
          );
        } finally {
          await db.$executeRawUnsafe("RESET ROLE;");
        }
      })()
    ).rejects.toThrow(/permission denied/i);

    // c) Jeweller B `authenticated` SELECT against Jeweller A's branches returns 0 rows!
    const crossTenantSqlRows = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claim.sub', '${ownerBUserId}', true);`
      );
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${ownerBUserId}","role":"authenticated"}', true);`
      );
      return tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.shop_branches WHERE shop_id = '${shopAId}';`
      );
    });
    expect(crossTenantSqlRows).toHaveLength(0);

    // d) Jeweller A `authenticated` SELECT sees own branches
    const ownerASqlRows = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE authenticated;");
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claim.sub', '${ownerAUserId}', true);`
      );
      await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims', '{"sub":"${ownerAUserId}","role":"authenticated"}', true);`
      );
      return tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.shop_branches WHERE shop_id = '${shopAId}';`
      );
    });
    expect(ownerASqlRows.length).toBeGreaterThanOrEqual(2);
  });

  it("5. Preserves historical branch references on deactivation and blocks unsafe deletion (no cascade delete)", async () => {
    const orderId = randomUUID();
    await db.$executeRawUnsafe(`
      CREATE TABLE public."${tempHistoryTableName}" (
        id UUID PRIMARY KEY,
        shop_id UUID NOT NULL,
        branch_id UUID NOT NULL REFERENCES public.shop_branches(id) ON DELETE RESTRICT,
        reference_code TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    await db.$executeRawUnsafe(
      `INSERT INTO public."${tempHistoryTableName}" (id, shop_id, branch_id, reference_code)
       VALUES ('${orderId}', '${shopAId}', '${branch2Id}', 'ORD-HIST-04C-1');`
    );

    await signOutAction();
    cookieStoreMap.clear();
    await signInWithPortalAction({ email: ownerAEmail, password: testPassword, portal: "seller" });

    // Reactivate & deactivate Branch 2 while referenced -> historical order + branch snapshot stay intact
    const reactivateRes = await setShopBranchStatusAction(shopAId, branch2Id, { isActive: true });
    expect(reactivateRes.success).toBe(true);
    const deactivateRes = await setShopBranchStatusAction(shopAId, branch2Id, { isActive: false });
    expect(deactivateRes.success).toBe(true);

    // Server Action deletion rejected when historical reference exists
    const deleteAttempt = await deleteShopBranchAction(shopAId, branch2Id);
    expect(deleteAttempt.success).toBe(false);
    if (!deleteAttempt.success) {
      expect(deleteAttempt.error.code).toBe("CONFLICT");
      expect(deleteAttempt.error.message).toMatch(/historical/i);
    }

    // Direct SQL DELETE also blocked cleanly by DB invariant trigger + ON DELETE RESTRICT
    await expect(
      db.$executeRawUnsafe(`DELETE FROM public.shop_branches WHERE id = '${branch2Id}';`)
    ).rejects.toThrow(/historical|violates foreign key constraint/i);

    // Verify historical order row and inactive branch metadata remain completely intact
    const preservedOrders = await db.$queryRawUnsafe<
      Array<{ id: string; branch_id: string; reference_code: string }>
    >(`SELECT id, branch_id, reference_code FROM public."${tempHistoryTableName}" WHERE id = '${orderId}';`);
    expect(preservedOrders).toHaveLength(1);
    expect(preservedOrders[0].branch_id).toBe(branch2Id);

    const preservedBranch = await db.shopBranch.findUnique({ where: { id: branch2Id } });
    expect(preservedBranch).toBeTruthy();
    expect(preservedBranch?.status).toBe("inactive");
    expect(preservedBranch?.name).toBe("Itwari Heritage Collection Counter");
    expect(preservedBranch?.pincode).toBe("440002");
  });
});
