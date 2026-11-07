import { createClient as createServerSupabase } from "@/lib/supabase/server";
import { db } from "@/lib/db";

export interface AppProfile {
  id: string;
  displayName: string | null;
  email: string | null;
  phone: string | null;
  accountStatus: string;
  avatarPath: string | null;
}

export interface AppShopMembership {
  id: string;
  shopId: string;
  role: string;
  status: string;
  shop: {
    id: string;
    slug: string;
    displayName: string;
    verificationStatus: string;
    sellingStatus: string;
  };
}

export interface AppSession {
  user: {
    id: string;
    email?: string;
    phone?: string;
  };
  profile: AppProfile | null;
  shopMemberships: AppShopMembership[];
  platformRoles: string[];
}

/**
 * Sanitizes return URLs to prevent open-redirect vulnerabilities.
 * Ensures destinations are relative paths starting with a single '/' and no protocol.
 */
export function sanitizeReturnUrl(url: string | null | undefined, defaultUrl: string = "/"): string {
  if (!url || typeof url !== "string") {
    return defaultUrl;
  }

  const trimmed = url.trim();

  // Must begin with a single slash, not double slash (//evil.com) or backslash (/\evil.com)
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return defaultUrl;
  }

  // Reject javascript:, data:, or any explicit scheme attempt
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return defaultUrl;
  }

  return trimmed;
}

/**
 * Resolves the authenticated user session, linked profile, active shop memberships,
 * and active platform role assignments server-side.
 */
export async function getCurrentSession(): Promise<AppSession | null> {
  const supabase = await createServerSupabase();

  let user = null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) {
      return null;
    }
    user = data.user;
  } catch {
    return null;
  }

  try {
    const [profile, memberships, roleAssignments] = await Promise.all([
      db.profile.findUnique({
        where: { id: user.id },
      }),
      db.shopMembership.findMany({
        where: {
          userId: user.id,
          status: "active",
        },
        include: {
          shop: {
            select: {
              id: true,
              slug: true,
              displayName: true,
              verificationStatus: true,
              sellingStatus: true,
            },
          },
        },
      }),
      db.platformRoleAssignment.findMany({
        where: {
          userId: user.id,
          revokedAt: null,
        },
        select: {
          roleCode: true,
        },
      }),
    ]);

    return {
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
      },
      profile: profile
        ? {
            id: profile.id,
            displayName: profile.displayName,
            email: profile.email,
            phone: profile.phone,
            accountStatus: profile.accountStatus,
            avatarPath: profile.avatarPath,
          }
        : null,
      shopMemberships: memberships.map((m) => ({
        id: m.id,
        shopId: m.shopId,
        role: m.role,
        status: m.status,
        shop: m.shop,
      })),
      platformRoles: roleAssignments.map((r) => r.roleCode),
    };
  } catch (err) {
    console.error("[SESSION] Error resolving session database state:", err);
    return {
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
      },
      profile: null,
      shopMemberships: [],
      platformRoles: [],
    };
  }
}

/**
 * Helper to check if an active session holds a specific platform role.
 */
export function hasPlatformRole(session: AppSession | null, roleCode: string): boolean {
  if (!session) return false;
  return session.platformRoles.includes(roleCode) || session.platformRoles.includes("super_admin");
}

/**
 * Helper to check if an active session has an active membership for a specific shop.
 */
export function isShopMember(session: AppSession | null, shopId: string): boolean {
  if (!session) return false;
  return session.shopMemberships.some((m) => m.shopId === shopId && m.status === "active");
}

/**
 * Helper to check if an active session is an owner of a specific shop.
 */
export function isShopOwner(session: AppSession | null, shopId: string): boolean {
  if (!session) return false;
  return session.shopMemberships.some(
    (m) => m.shopId === shopId && m.status === "active" && m.role === "owner"
  );
}
