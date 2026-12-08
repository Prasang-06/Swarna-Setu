import "server-only";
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

export interface AuthAssurance {
  aal: "aal1" | "aal2";
  hasMfa: boolean;
  lastSignInAt: string | null;
  authAgeSeconds: number | null;
  isFreshAuth: boolean;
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
  platformPermissions?: string[];
  authAssurance?: AuthAssurance;
}

const FRESH_AUTH_WINDOW_SECONDS = 30 * 60;

export function buildAuthAssurance(
  lastSignInAt?: string | null,
  aal: "aal1" | "aal2" = "aal1"
): AuthAssurance {
  const normalizedAal = aal === "aal2" ? "aal2" : "aal1";
  let authAgeSeconds: number | null = null;
  let isFreshAuth = false;

  if (lastSignInAt) {
    const parsedMs = Date.parse(lastSignInAt);
    if (Number.isFinite(parsedMs)) {
      authAgeSeconds = Math.floor((Date.now() - parsedMs) / 1000);
      isFreshAuth = authAgeSeconds >= -60 && authAgeSeconds <= FRESH_AUTH_WINDOW_SECONDS;
    }
  }

  return {
    aal: normalizedAal,
    hasMfa: normalizedAal === "aal2",
    lastSignInAt: lastSignInAt ?? null,
    authAgeSeconds,
    isFreshAuth: normalizedAal === "aal2" || isFreshAuth,
  };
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
 * 
 * FAIL-CLOSED INVARIANT:
 * If user profile is missing, suspended, inactive, or database error occurs,
 * memberships and roles are cleared to prevent unauthorized privilege evaluation.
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
          revokedAt: null,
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

    let activeProfile = profile;

    // Resilient Profile Provisioning / Self-Healing:
    // If authenticated user exists but public.profiles record is missing,
    // safely provision it using verified Supabase Auth user identity.
    if (!activeProfile) {
      const meta = user.user_metadata || {};
      const fallbackName =
        (meta.full_name as string) ||
        (meta.name as string) ||
        (user.email ? user.email.split("@")[0] : "Customer");
      const fallbackAvatar =
        (meta.avatar_url as string) || (meta.picture as string) || null;

      try {
        activeProfile = await db.profile.upsert({
          where: { id: user.id },
          update: {},
          create: {
            id: user.id,
            email: user.email ? user.email.toLowerCase().trim() : null,
            phone: user.phone || null,
            displayName: fallbackName,
            avatarPath: fallbackAvatar,
            accountStatus: "active",
          },
        });
      } catch (upsertErr) {
        console.error("[SESSION] Failed to auto-provision missing profile in session:", upsertErr);
      }
    } else if (activeProfile.accountStatus === "active") {
      // Only enrich missing/placeholder fields on active profiles; never overwrite verified data or touch suspended profiles
      const meta = user.user_metadata || {};
      const googleName = (meta.full_name as string) || (meta.name as string);
      const googleAvatar = (meta.avatar_url as string) || (meta.picture as string);
      if (googleName && (!activeProfile.displayName || activeProfile.displayName === user.email?.split("@")[0])) {
        try {
          activeProfile = await db.profile.update({
            where: { id: user.id },
            data: {
              displayName: googleName,
              ...(googleAvatar && !activeProfile.avatarPath ? { avatarPath: googleAvatar } : {}),
            },
          });
        } catch {
          // Ignore transient update race
        }
      }
    }

    // Account Status Invariant: If profile is missing or not active, clear privileged memberships and roles
    const isProfileActive = activeProfile?.accountStatus === "active";
    const resolvedRoles = isProfileActive ? roleAssignments.map((r) => r.roleCode) : [];
    let resolvedPermissions: string[] = [];
    if (isProfileActive && resolvedRoles.length > 0 && db.platformRolePermission?.findMany) {
      try {
        const permRows = await db.platformRolePermission.findMany({
          where: { roleCode: { in: resolvedRoles } },
          select: { permission: { select: { code: true } } },
        });
        resolvedPermissions = Array.from(new Set(permRows.map((p) => p.permission.code)));
      } catch {
        resolvedPermissions = [];
      }
    }

    let currentAal: "aal1" | "aal2" = "aal1";
    try {
      const mfaClient = (supabase.auth as unknown as {
        mfa?: { getAuthenticatorAssuranceLevel?: () => Promise<{ data?: { currentLevel?: string | null } | null }> };
      })?.mfa;
      if (mfaClient?.getAuthenticatorAssuranceLevel) {
        const { data: aalData } = await mfaClient.getAuthenticatorAssuranceLevel();
        if (aalData?.currentLevel === "aal2") {
          currentAal = "aal2";
        }
      }
    } catch {
      currentAal = "aal1";
    }

    const authAssurance = buildAuthAssurance(
      (user as { last_sign_in_at?: string | null }).last_sign_in_at ?? null,
      currentAal
    );

    return {
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
      },
      profile: activeProfile
        ? {
            id: activeProfile.id,
            displayName: activeProfile.displayName,
            email: activeProfile.email,
            phone: activeProfile.phone,
            accountStatus: activeProfile.accountStatus,
            avatarPath: activeProfile.avatarPath,
          }
        : null,
      shopMemberships: isProfileActive
        ? memberships.map((m) => ({
            id: m.id,
            shopId: m.shopId,
            role: m.role,
            status: m.status,
            shop: m.shop,
          }))
        : [],
      platformRoles: resolvedRoles,
      platformPermissions: resolvedPermissions,
      authAssurance,
    };
  } catch (err) {
    console.error("[SESSION] Error resolving session database state:", err);
    // Fail closed on database or query errors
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
 * Helper to check if an active session belongs to an active user account.
 * Fails closed if session or profile is missing, or accountStatus is not "active".
 */
export function hasActiveAccount(session: AppSession | null): boolean {
  if (!session || !session.profile) return false;
  return session.profile.accountStatus === "active";
}

/**
 * Helper to check if an active session holds a specific platform role.
 * Enforces that the profile account status MUST be 'active'.
 * Suspended, inactive, or missing profiles fail closed.
 */
export function hasPlatformRole(session: AppSession | null, roleCode: string): boolean {
  if (!session || !session.profile || session.profile.accountStatus !== "active") {
    return false;
  }
  // Distinct functional Founder role checks must NEVER conflate CEO and CTO or fallback to super_admin.
  if (roleCode === "founder_ceo" || roleCode === "founder_cto") {
    return session.platformRoles.includes(roleCode);
  }
  return (
    session.platformRoles.includes(roleCode) ||
    session.platformRoles.includes("founder_ceo") ||
    session.platformRoles.includes("founder_cto") ||
    session.platformRoles.includes("super_admin")
  );
}

/**
 * Helper to check if an active session has an active membership for a specific shop.
 * Enforces that the profile account status MUST be 'active'.
 * Suspended, inactive, or missing profiles fail closed.
 */
export function isShopMember(session: AppSession | null, shopId: string): boolean {
  if (!session || !session.profile || session.profile.accountStatus !== "active") {
    return false;
  }
  return session.shopMemberships.some((m) => m.shopId === shopId && m.status === "active");
}

/**
 * Helper to check if an active session is an owner of a specific shop.
 * Enforces that the profile account status MUST be 'active'.
 * Suspended, inactive, or missing profiles fail closed.
 */
export function isShopOwner(session: AppSession | null, shopId: string): boolean {
  if (!session || !session.profile || session.profile.accountStatus !== "active") {
    return false;
  }
  return session.shopMemberships.some(
    (m) => m.shopId === shopId && m.status === "active" && m.role === "owner"
  );
}
