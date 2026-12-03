import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

const mockRedirect = vi.fn((url: string) => {
  const err = new Error(`NEXT_REDIRECT:${url}`);
  throw err;
});

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentSession: vi.fn(),
  };
});

import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import { requireShopMembership } from "@/lib/auth/guards";
import {
  DEFAULT_INVITATION_EXPIRY_HOURS,
  INVITATION_STATES,
  STANDARD_SHOP_ROLES,
  normalizeEmailAddress,
  parseAssignableTeamRole,
  resolveEffectiveInvitationStatus,
  toStandardShopRole,
} from "@/lib/team/roles";
import {
  computeInvitationExpiry,
  generateInvitationToken,
  hashInvitationToken,
} from "@/lib/team/tokens";
import {
  acceptTeamInvitationSchema,
  changeTeamMemberRoleSchema,
  createTeamInvitationSchema,
  revokeTeamMembershipSchema,
} from "@/lib/team/schemas";
import { dispatchInvitationEmail, isOutboundEmailConfigured } from "@/lib/team/invite-delivery";

const mockedGetCurrentSession = vi.mocked(getCurrentSession);

describe("Module 04D Unit Suite: Team RBAC Roles, Tokens, Validation & Guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. Standardized Shop Role Normalization & Decision 08 Guardrails", () => {
    it("exposes standardized OWNER / MANAGER / STAFF role constants and invitation states", () => {
      expect(STANDARD_SHOP_ROLES).toEqual(["OWNER", "MANAGER", "STAFF"]);
      expect(INVITATION_STATES).toEqual(["PENDING", "ACCEPTED", "EXPIRED", "REVOKED"]);
    });

    it("normalizes DB roles conservatively to standardized roles without elevating staff", () => {
      expect(toStandardShopRole("owner")).toBe("OWNER");
      expect(toStandardShopRole("OWNER")).toBe("OWNER");
      expect(toStandardShopRole("manager")).toBe("MANAGER");
      expect(toStandardShopRole("staff")).toBe("STAFF");
      expect(toStandardShopRole("catalogue_staff")).toBe("STAFF");
      expect(toStandardShopRole("finance_staff")).toBe("STAFF");
      expect(toStandardShopRole("")).toBe("STAFF");
      expect(toStandardShopRole(null)).toBe("STAFF");
    });

    it("parseAssignableTeamRole strictly accepts MANAGER/STAFF and blocks OWNER escalation", () => {
      expect(parseAssignableTeamRole("MANAGER")).toBe("manager");
      expect(parseAssignableTeamRole("manager")).toBe("manager");
      expect(parseAssignableTeamRole("STAFF")).toBe("staff");
      expect(parseAssignableTeamRole("staff")).toBe("staff");
      expect(parseAssignableTeamRole("OWNER")).toBeNull();
      expect(parseAssignableTeamRole("owner")).toBeNull();
      expect(parseAssignableTeamRole("super_admin")).toBeNull();
    });
  });

  describe("2. Cryptographic Invitation Token Generation & Non-Reversible Hashing", () => {
    it("generates unique high-entropy URL-safe tokens and deterministic 64-hex SHA-256 hashes", () => {
      const tokenA = generateInvitationToken();
      const tokenB = generateInvitationToken();

      expect(tokenA).not.toBe(tokenB);
      expect(tokenA.length).toBeGreaterThanOrEqual(42);
      expect(/^[A-Za-z0-9_-]+$/.test(tokenA)).toBe(true);

      const hashA = hashInvitationToken(tokenA);
      const hashB = hashInvitationToken(tokenB);

      expect(hashA).toHaveLength(64);
      expect(/^[0-9a-f]{64}$/.test(hashA)).toBe(true);
      expect(hashA).not.toBe(tokenA);
      expect(hashA).not.toBe(hashB);
      expect(hashInvitationToken(tokenA)).toBe(hashA);
    });

    it("computes bounded invitation expiry and transitions overdue pending state to EXPIRED", () => {
      const now = new Date("2026-11-09T12:00:00.000Z");
      const expiry = computeInvitationExpiry(DEFAULT_INVITATION_EXPIRY_HOURS, now);
      expect(expiry.getTime() - now.getTime()).toBe(72 * 60 * 60 * 1000);

      expect(
        resolveEffectiveInvitationStatus("pending", new Date("2026-11-10T12:00:00.000Z"), now)
      ).toBe("PENDING");
      expect(
        resolveEffectiveInvitationStatus("pending", new Date("2026-11-09T11:59:59.000Z"), now)
      ).toBe("EXPIRED");
      expect(resolveEffectiveInvitationStatus("revoked", expiry, now)).toBe("REVOKED");
      expect(resolveEffectiveInvitationStatus("accepted", expiry, now)).toBe("ACCEPTED");
    });
  });

  describe("3. Team Invitation & Role Schemas", () => {
    it("normalizes email and validates strict invitation inputs", () => {
      expect(normalizeEmailAddress("  Staff.User@Example.COM  ")).toBe("staff.user@example.com");

      const ok = createTeamInvitationSchema.safeParse({
        email: "artisan@aurivon.in",
        role: "MANAGER",
      });
      expect(ok.success).toBe(true);

      const rejectOwner = createTeamInvitationSchema.safeParse({
        email: "boss@aurivon.in",
        role: "OWNER",
      });
      expect(rejectOwner.success).toBe(false);

      const rejectRoleOwner = changeTeamMemberRoleSchema.safeParse({ role: "owner" });
      expect(rejectRoleOwner.success).toBe(false);

      const rejectShortToken = acceptTeamInvitationSchema.safeParse({ token: "short" });
      expect(rejectShortToken.success).toBe(false);

      const longReason = revokeTeamMembershipSchema.safeParse({ reason: "x".repeat(501) });
      expect(longReason.success).toBe(false);
    });
  });

  describe("4. requireShopMembership Live Guard Enforcement", () => {
    const activeSession: AppSession = {
      user: { id: "usr-team-1", email: "staff@example.com" },
      profile: {
        id: "usr-team-1",
        displayName: "Staff User",
        email: "staff@example.com",
        phone: null,
        accountStatus: "active",
        avatarPath: null,
      },
      shopMemberships: [
        {
          id: "mem-b",
          shopId: "shop-b",
          role: "staff",
          status: "active",
          shop: {
            id: "shop-b",
            slug: "shop-b",
            displayName: "Shop B",
            verificationStatus: "verified",
            sellingStatus: "active",
          },
        },
      ],
      platformRoles: [],
    };

    it("permits access to active Shop B while immediately redirecting unauthorized/revoked Shop A", async () => {
      mockedGetCurrentSession.mockResolvedValue(activeSession);

      await expect(requireShopMembership("shop-b")).resolves.toEqual(activeSession);
      await expect(requireShopMembership("shop-a", "/seller/dashboard")).rejects.toThrow(
        /NEXT_REDIRECT:\/seller\/login\?error=unauthorized_shop/
      );
    });
  });

  describe("5. Honest Outbound Email Delivery Reporting", () => {
    it("reports provider_unavailable when no email provider is configured without simulating sent", async () => {
      const prevResend = process.env.RESEND_API_KEY;
      const prevFrom = process.env.TEAM_INVITE_FROM_EMAIL;
      delete process.env.RESEND_API_KEY;
      delete process.env.TEAM_INVITE_FROM_EMAIL;

      try {
        expect(isOutboundEmailConfigured()).toBe(false);
        const token = generateInvitationToken();
        const report = await dispatchInvitationEmail({
          invitationId: "inv-1",
          shopId: "shop-1",
          shopDisplayName: "Aurivon Heritage",
          invitedEmail: "staff@example.com",
          role: "STAFF",
          invitedByName: "Owner",
          expiresAt: new Date(Date.now() + 3600_000),
          rawToken: token,
        });

        expect(report.status).toBe("provider_unavailable");
        expect(report.provider).toBeNull();
        expect(JSON.stringify(report)).not.toContain(token);
      } finally {
        if (prevResend) process.env.RESEND_API_KEY = prevResend;
        if (prevFrom) process.env.TEAM_INVITE_FROM_EMAIL = prevFrom;
      }
    });
  });
});

