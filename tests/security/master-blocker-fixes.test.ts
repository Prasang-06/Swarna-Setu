import { randomUUID } from "node:crypto";
import { describe, it, expect, afterEach, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { db, resolveRuntimeDatabaseUrl } from "@/lib/db";
import { validateAdminAccess, VALID_ADMIN_ROLES } from "@/lib/auth/guards";
import type { AppSession } from "@/lib/auth/session";
import { trackAnalyticsEvent } from "@/lib/analytics/events";
import { createPaymentIntent } from "@/lib/payments/service";

function makeAdminSession(roleCode: string, permissions: string[]): AppSession {
  return {
    user: { id: randomUUID(), email: "leader@aurivon.in" },
    profile: {
      id: randomUUID(),
      displayName: "Leadership Member",
      email: "leader@aurivon.in",
      phone: null,
      accountStatus: "active",
      avatarPath: null,
    },
    shopMemberships: [],
    platformRoles: [roleCode],
    platformPermissions: permissions,
  };
}

describe("Master Production Blocker Resolution Regression Suite", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("1. resolves runtime database URL cleanly across DATABASE_URL, POSTGRES_PRISMA_URL, and POSTGRES_URL", () => {
    expect(
      resolveRuntimeDatabaseUrl({
        DATABASE_URL: "postgresql://primary:6543/db",
        POSTGRES_URL: "postgresql://fallback:6543/db",
      })
    ).toBe("postgresql://primary:6543/db");

    expect(
      resolveRuntimeDatabaseUrl({
        POSTGRES_PRISMA_URL: "postgresql://prisma:6543/db",
        POSTGRES_URL: "postgresql://postgres:6543/db",
      })
    ).toBe("postgresql://prisma:6543/db");

    expect(
      resolveRuntimeDatabaseUrl({
        POSTGRES_URL: "postgresql://vercel-pg:6543/db",
      })
    ).toBe("postgresql://vercel-pg:6543/db");

    expect(resolveRuntimeDatabaseUrl({})).toBeUndefined();
  });

  it("2. authorizes all six leadership department head & founder roles cleanly", () => {
    const requiredTeamRoles = [
      "founder_ceo",
      "founder_cto",
      "strategy_admin",
      "finance_admin",
      "marketing_admin",
      "ops_admin",
    ] as const;

    for (const role of requiredTeamRoles) {
      expect(VALID_ADMIN_ROLES).toContain(role);
      const decision = validateAdminAccess(
        makeAdminSession(role, [`department.${role}.read`])
      );
      expect(decision.allowed).toBe(true);
    }

    const suspendedDecision = validateAdminAccess({
      ...makeAdminSession("founder_ceo", ["platform.admin"]),
      profile: {
        id: randomUUID(),
        displayName: "Suspended Founder",
        email: "suspended@aurivon.in",
        phone: null,
        accountStatus: "suspended",
        avatarPath: null,
      },
    });
    expect(suspendedDecision.allowed).toBe(false);
    expect(suspendedDecision.reason).toBe("account_inactive");
  });

  it("3. verifies CSO (strategy_admin) & CMO (marketing_admin) permissions exist in local dev PostgreSQL", async () => {
    const counts = await db.platformRolePermission.groupBy({
      by: ["roleCode"],
      where: {
        roleCode: {
          in: [
            "founder_ceo",
            "founder_cto",
            "strategy_admin",
            "finance_admin",
            "marketing_admin",
            "ops_admin",
          ],
        },
      },
      _count: { permissionId: true },
    });

    const countMap = new Map(counts.map((c) => [c.roleCode, c._count.permissionId]));
    expect(countMap.get("founder_ceo") ?? 0).toBeGreaterThanOrEqual(40);
    expect(countMap.get("founder_cto") ?? 0).toBeGreaterThanOrEqual(40);
    expect(countMap.get("strategy_admin") ?? 0).toBeGreaterThanOrEqual(8);
    expect(countMap.get("finance_admin") ?? 0).toBeGreaterThanOrEqual(10);
    expect(countMap.get("marketing_admin") ?? 0).toBeGreaterThanOrEqual(8);
    expect(countMap.get("ops_admin") ?? 0).toBeGreaterThanOrEqual(10);
  });

  it("4. persists expanded conversion analytics events allowed by chk_analytics_event_name", async () => {
    const sessionTag = `blocker-test-${randomUUID()}`;
    const eventsToVerify = [
      "page_view",
      "order_created",
      "payment_verified",
      "product_published",
      "customer_registered",
    ] as const;

    try {
      for (const evt of eventsToVerify) {
        const ok = await trackAnalyticsEvent({
          eventName: evt,
          sessionId: sessionTag,
          metadata: { source: "regression_test" },
        });
        expect(ok).toBe(true);
      }

      const persisted = await db.analyticsEvent.findMany({
        where: { sessionId: sessionTag },
        select: { eventName: true },
      });
      expect(persisted.map((r) => r.eventName).sort()).toEqual(
        [...eventsToVerify].sort()
      );
    } finally {
      await db.analyticsEvent.deleteMany({ where: { sessionId: sessionTag } });
    }
  });

  it("5. blocks createPaymentIntent in production when mock_gateway is invoked or live keys are absent", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.PAYMENT_PROVIDER_KEY;
    delete process.env.PAYMENT_PROVIDER_SECRET;

    await expect(
      createPaymentIntent({
        orderId: randomUUID(),
        shopId: randomUUID(),
        customerId: randomUUID(),
        amount: 2500,
        provider: "mock_gateway",
      })
    ).rejects.toThrow(/live payment gateway|Mock payment gateway/i);
  });
});
