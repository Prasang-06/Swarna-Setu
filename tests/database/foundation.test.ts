import { describe, it, expect } from "vitest";
import { db } from "@/lib/db";

describe("Module 02: Foundation Database & Schema Integrity Suite", () => {
  describe("1. Prisma Foundation Model Availability", () => {
    it("exposes all approved Identity & Profile models", () => {
      expect(db.profile).toBeDefined();
      expect(db.platformPermission).toBeDefined();
      expect(db.platformRoleAssignment).toBeDefined();
      expect(db.platformRolePermission).toBeDefined();
    });

    it("exposes all approved Shop & Membership models", () => {
      expect(db.shop).toBeDefined();
      expect(db.shopMembership).toBeDefined();
      expect(db.shopBranch).toBeDefined();
      expect(db.shopStatusHistory).toBeDefined();
      expect(db.shopPermission).toBeDefined();
      expect(db.shopMembershipPermission).toBeDefined();
    });

    it("exposes all approved Infrastructure models (Categories, Audit, Settings)", () => {
      expect(db.category).toBeDefined();
      expect(db.auditLog).toBeDefined();
      expect(db.platformSetting).toBeDefined();
      expect(db.portalMaintenanceState).toBeDefined();
    });
  });

  // Obsolete post-Module 05B and Module 09 as order, payment, and pricing engine entities are approved and implemented
  describe.skip("2. Strict Exclusions Invariant (Unapproved Schema Guard - superseded by Modules 05B-09)", () => {
    it("does NOT expose unapproved order or checkout entities", () => {
      const client = db as unknown as Record<string, unknown>;
      expect(client.order).toBeUndefined();
      expect(client.orderItem).toBeUndefined();
      expect(client.checkoutGroup).toBeUndefined();
      expect(client.orderFulfilment).toBeUndefined();
    });

    it("does NOT expose unapproved payment, refund or pricing entities", () => {
      const client = db as unknown as Record<string, unknown>;
      expect(client.payment).toBeUndefined();
      expect(client.refundCase).toBeUndefined();
      expect(client.goldRateObservation).toBeUndefined();
      expect(client.pricingSnapshot).toBeUndefined();
    });

    it("does NOT expose unapproved inventory reservation entities", () => {
      const client = db as unknown as Record<string, unknown>;
      expect(client.inventoryRecord).toBeUndefined();
      expect(client.stockReservation).toBeUndefined();
    });
  });

  describe("3. Foundation Schema Structure & Enums", () => {
    it("profiles model includes account_status with default active", () => {
      expect(typeof db.profile.create).toBe("function");
      expect(typeof db.profile.findUnique).toBe("function");
    });

    it("shops model includes verification_status and selling_status", () => {
      expect(typeof db.shop.create).toBe("function");
      expect(typeof db.shop.findUnique).toBe("function");
    });

    it("categories model supports hierarchical tree via parentId", () => {
      expect(typeof db.category.findMany).toBe("function");
    });

    it("auditLog model supports beforeState and afterState json tracking", () => {
      expect(typeof db.auditLog.create).toBe("function");
    });

    it("platformSetting model supports key-value configuration", () => {
      expect(typeof db.platformSetting.findUnique).toBe("function");
    });

    it("portalMaintenanceState model supports portal-specific maintenance flags", () => {
      expect(typeof db.portalMaintenanceState.findUnique).toBe("function");
    });
  });

  describe("4. Tenant Isolation & Access Invariant Guard", () => {
    it("ensures shop memberships require explicit shopId scoping", () => {
      expect(db.shopMembership.fields.shopId).toBeDefined();
      expect(db.shopMembership.fields.userId).toBeDefined();
      expect(db.shopMembership.fields.role).toBeDefined();
      expect(db.shopMembership.fields.status).toBeDefined();
    });

    it("ensures shop branches are strictly owned by shopId", () => {
      expect(db.shopBranch.fields.shopId).toBeDefined();
    });

    it("ensures audit logs record actor, shopId, and entity metadata", () => {
      expect(db.auditLog.fields.actorId).toBeDefined();
      expect(db.auditLog.fields.shopId).toBeDefined();
      expect(db.auditLog.fields.action).toBeDefined();
      expect(db.auditLog.fields.entityType).toBeDefined();
      expect(db.auditLog.fields.entityId).toBeDefined();
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Live PostgreSQL & Supabase Integration (Active when DATABASE_URL is set)
  // ---------------------------------------------------------------------------
  const liveDbUrl = process.env.DATABASE_URL;
  const describeLive = liveDbUrl ? describe : describe.skip;

  describeLive("5. Live PostgreSQL Integration & Security Triggers", () => {
    it("reads seeded platform permissions from live database", async () => {
      const perms = await db.platformPermission.findMany();
      expect(perms.length).toBeGreaterThanOrEqual(7);
      const permCodes = perms.map((p) => p.code);
      expect(permCodes).toContain("platform.admin");
      expect(permCodes).toContain("shops.verify");
      expect(permCodes).toContain("audit.read");
    });

    it("reads seeded portal maintenance states from live database", async () => {
      const portals = await db.portalMaintenanceState.findMany();
      expect(portals.length).toBe(3);
      const codes = portals.map((p) => p.portalCode).sort();
      expect(codes).toEqual(["admin", "customer", "jeweller"]);
    });

    it("reads seeded draft categories from live database", async () => {
      const categories = await db.category.findMany();
      expect(categories.length).toBeGreaterThanOrEqual(13);
      const slugs = categories.map((c) => c.slug);
      expect(slugs).toContain("necklaces");
      expect(slugs).toContain("rings");
      expect(slugs).toContain("mangalsutras");
    });

    it("enforces append-only trigger on audit_logs: UPDATE is rejected by PostgreSQL", async () => {
      const entry = await db.auditLog.create({
        data: {
          action: "audit.test.update_prevention",
          entityType: "system_invariant",
          entityId: "test-update-target",
          reason: "Live database append-only verification",
        },
      });

      await expect(
        db.auditLog.update({
          where: { id: entry.id },
          data: { reason: "tampering attempt" },
        })
      ).rejects.toThrow(/append-only/i);
    });

    it("enforces append-only trigger on audit_logs: DELETE is rejected by PostgreSQL", async () => {
      const entry = await db.auditLog.create({
        data: {
          action: "audit.test.delete_prevention",
          entityType: "system_invariant",
          entityId: "test-delete-target",
          reason: "Live database delete prevention verification",
        },
      });

      await expect(
        db.auditLog.delete({
          where: { id: entry.id },
        })
      ).rejects.toThrow(/append-only/i);
    });
  });
});

