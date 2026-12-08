"use server";

import "server-only";
import { z } from "zod";
import { startJewellerOnboardingAction } from "@/actions/onboarding";
import { db } from "@/lib/db";
import { createClient as createServerSupabase } from "@/lib/supabase/server";
import {
  buildAuthAssurance,
  getCurrentSession,
  hasActiveAccount,
  sanitizeReturnUrl,
  type AppSession,
} from "@/lib/auth/session";
import { resolveFounderIdentity, type FounderFunctionalRole, type FounderRoleCode } from "@/lib/admin/founder-authority";
import {
  validateCustomerAccess,
  validateSellerAccess,
  validateAdminAccess,
} from "@/lib/auth/guards";
import { ActionResponse, successResponse, errorResponse } from "@/lib/types/action-response";
import {
  AUTH_SERVICE_UNAVAILABLE_MESSAGE,
  isSupabaseServiceUnavailableError,
  mapDatabaseError,
} from "@/lib/errors/db-error-mapper";
import { AppError, ForbiddenError, UnauthorizedError, ValidationError, ConflictError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import {
  assertHoneypotClean,
  enforceActionRateLimit,
  verifyOptionalTurnstileToken,
} from "@/lib/security/anti-spam";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";

export type PortalType = "customer" | "seller" | "admin";

export interface SessionSummary {
  authenticated: boolean;
  userId?: string;
  email?: string | null;
  displayName?: string | null;
  phone?: string | null;
  accountStatus?: string;
  portalRole: PortalType | "guest";
  availablePortals?: PortalType[];
  shopMemberships: Array<{
    shopId: string;
    slug: string;
    displayName: string;
    role: string;
    verificationStatus: string;
    sellingStatus: string;
  }>;
  platformRoles: string[];
  founderIdentity?: {
    isFounder: boolean;
    roleCode: FounderRoleCode | null;
    functionalRole: FounderFunctionalRole | null;
    title: "Co-Founder & CEO" | "Co-Founder & CTO" | null;
  };
}

function buildSessionSummary(session: AppSession | null): SessionSummary {
  if (!session || !session.user) {
    return {
      authenticated: false,
      portalRole: "guest",
      availablePortals: [],
      shopMemberships: [],
      platformRoles: [],
    };
  }

  const founder = resolveFounderIdentity(session);

  const availablePortals: PortalType[] = [];
  if (validateCustomerAccess(session).allowed) {
    availablePortals.push("customer");
  }
  if (validateSellerAccess(session).allowed) {
    availablePortals.push("seller");
  }
  if (validateAdminAccess(session).allowed) {
    availablePortals.push("admin");
  }

  let portalRole: PortalType = "customer";
  if (availablePortals.includes("admin")) {
    portalRole = "admin";
  } else if (availablePortals.includes("seller")) {
    portalRole = "seller";
  }

  return {
    authenticated: true,
    userId: session.user.id,
    email: session.profile?.email ?? session.user.email ?? null,
    displayName: session.profile?.displayName ?? null,
    phone: session.profile?.phone ?? session.user.phone ?? null,
    accountStatus: session.profile?.accountStatus ?? "missing",
    portalRole,
    availablePortals,
    shopMemberships: session.shopMemberships.map((m) => ({
      shopId: m.shopId,
      slug: m.shop.slug,
      displayName: m.shop.displayName,
      role: m.role,
      verificationStatus: m.shop.verificationStatus,
      sellingStatus: m.shop.sellingStatus,
    })),
    platformRoles: session.platformRoles,
    founderIdentity: {
      isFounder: founder.isFounder,
      roleCode: founder.roleCode,
      functionalRole: founder.functionalRole,
      title: founder.title,
    },
  };
}

/**
 * Verifies that the configured Supabase Auth service is reachable before triggering
 * browser redirects (e.g. Google OAuth) or credential requests.
 */
export async function checkAuthServiceHealthAction(): Promise<ActionResponse<{ reachable: boolean }>> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !anonKey) {
    return errorResponse("AUTH_NOT_CONFIGURED", "Sign-in is not yet connected for this deployment.");
  }

  try {
    const healthUrl = `${supabaseUrl.replace(/\/+$/, "")}/auth/v1/health`;
    const response = await fetch(healthUrl, {
      method: "GET",
      headers: { apikey: anonKey },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });

    if (response.status >= 500) {
      return errorResponse("AUTH_SERVICE_UNAVAILABLE", AUTH_SERVICE_UNAVAILABLE_MESSAGE);
    }

    return successResponse({ reachable: true });
  } catch (error) {
    logger.warn("Supabase Auth health preflight unreachable", {
      reason: error instanceof Error ? error.message : String(error),
    });
    return errorResponse("AUTH_SERVICE_UNAVAILABLE", AUTH_SERVICE_UNAVAILABLE_MESSAGE);
  }
}

/**
 * Safe, non-throwing server action for client headers and components
 * to query the current authenticated user summary.
 */
export async function getSessionSummaryAction(): Promise<ActionResponse<SessionSummary>> {
  try {
    const session = await getCurrentSession();
    return successResponse(buildSessionSummary(session));
  } catch (error) {
    logger.error("Failed to fetch session summary", error);
    return successResponse(buildSessionSummary(null));
  }
}

const signInSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
  portal: z.enum(["customer", "seller", "admin"]),
  returnUrl: z.string().optional().nullable(),
});

export async function loadSessionDirectForUser(
  userId: string,
  email?: string,
  phone?: string,
  options?: { lastSignInAt?: string | null; aal?: "aal1" | "aal2" }
): Promise<AppSession> {
  const [profile, memberships, roleAssignments] = await Promise.all([
    db.profile.findUnique({ where: { id: userId } }),
    db.shopMembership.findMany({
      where: { userId, status: "active", revokedAt: null },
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
      where: { userId, revokedAt: null },
      select: { roleCode: true },
    }),
  ]);

  let activeProfile = profile;
  if (!activeProfile) {
    try {
      activeProfile = await db.profile.upsert({
        where: { id: userId },
        update: {},
        create: {
          id: userId,
          email: email ? email.toLowerCase().trim() : null,
          phone: phone ?? null,
          displayName: email ? email.split("@")[0] : "AURIVON Member",
          accountStatus: "active",
        },
      });
    } catch {
      activeProfile = await db.profile.findUnique({ where: { id: userId } });
    }
  }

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

  return {
    user: { id: userId, email, phone },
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
    authAssurance: buildAuthAssurance(
      options?.lastSignInAt ?? new Date().toISOString(),
      options?.aal ?? "aal1"
    ),
  };
}

/**
 * Authenticates via Supabase Auth SSR cookies and strictly verifies portal authorization.
 * Fails closed and clears cookies if the account lacks authority for the requested portal.
 */
export async function signInWithPortalAction(
  input: unknown
): Promise<ActionResponse<{ redirectTo: string; summary: SessionSummary }>> {
  try {
    const parseResult = signInSchema.safeParse(input);
    if (!parseResult.success) {
      const issues = parseResult.error.issues.map((i) => ({
        field: i.path.join("."),
        code: "INVALID_FIELD",
        message: i.message,
      }));
      throw new ValidationError("Please check your login credentials.", issues);
    }

    const { email, password, portal, returnUrl } = parseResult.data;
    await enforceActionRateLimit({
      namespace: "portal_signin",
      keySuffix: email.toLowerCase(),
      limit: 12,
      windowMs: 15 * 60_000,
      message: "Too many sign-in attempts. Please wait a few minutes and try again.",
    });

    const supabase = await createServerSupabase();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.toLowerCase(),
      password,
    });

    if (error) {
      if (isSupabaseServiceUnavailableError(error)) {
        throw new AppError(AUTH_SERVICE_UNAVAILABLE_MESSAGE, "AUTH_SERVICE_UNAVAILABLE", 503);
      }
      throw new UnauthorizedError("Invalid email or password. Please verify your credentials.");
    }
    if (!data?.user) {
      throw new UnauthorizedError("Invalid email or password. Please verify your credentials.");
    }

    const session = await loadSessionDirectForUser(
      data.user.id,
      data.user.email,
      data.user.phone
    );

    if (!hasActiveAccount(session)) {
      await supabase.auth.signOut();
      throw new ForbiddenError("Your account is suspended or inactive. Contact platform support.");
    }

    if (portal === "customer") {
      const decision = validateCustomerAccess(session);
      if (!decision.allowed) {
        await supabase.auth.signOut();
        throw new ForbiddenError("Access denied for Customer Storefront.");
      }
    } else if (portal === "seller") {
      const decision = validateSellerAccess(session);
      if (!decision.allowed) {
        await supabase.auth.signOut();
        throw new ForbiddenError(
          "Access denied. This account does not hold an active jeweller showroom membership."
        );
      }
    } else if (portal === "admin") {
      const decision = validateAdminAccess(session);
      if (!decision.allowed) {
        await supabase.auth.signOut();
        logger.warn("Unauthorized admin login attempt rejected", {
          userId: data.user.id,
        });
        throw new ForbiddenError(
          "Access denied. Platform Administrative privileges are required for this portal."
        );
      }

      await db.auditLog.create({
        data: {
          actorId: data.user.id,
          actorRole: session.platformRoles[0] ?? "admin",
          action: "admin.session.login",
          entityType: "profile",
          entityId: data.user.id,
          reason: "Administrator authenticated into Central Governance Console",
        },
      });
    }

    const hasDraftOnboarding =
      portal === "seller" &&
      session.shopMemberships.some((m) => m.status === "active") &&
      session.shopMemberships
        .filter((m) => m.status === "active")
        .every((m) => m.shop.verificationStatus === "not_submitted");

    const defaultFallback =
      portal === "admin"
        ? "/admin/dashboard"
        : portal === "seller"
        ? hasDraftOnboarding
          ? "/seller/onboarding"
          : "/seller/dashboard"
        : "/customer/account";

    const redirectTo = sanitizeReturnUrl(returnUrl, defaultFallback);

    logger.info("User signed in cleanly", {
      userId: data.user.id,
      portal,
    });

    return successResponse({
      redirectTo,
      summary: buildSessionSummary(session),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    logger.error("Portal sign-in unexpected error", mapped);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

const registerCustomerSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters.").max(120),
  email: z.string().trim().email("Please enter a valid email address."),
  phone: z.string().trim().min(10, "Please enter a valid 10-digit phone number.").max(20),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
});

/**
 * Registers a new customer account via Supabase Auth and ensures active Profile record.
 */
export async function registerCustomerAction(
  input: unknown
): Promise<ActionResponse<{ requiresEmailConfirmation: boolean; redirectTo: string }>> {
  try {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    assertHoneypotClean(raw.website, "customer_registration");

    const parseResult = registerCustomerSchema.safeParse(raw);
    if (!parseResult.success) {
      const issues = parseResult.error.issues.map((i) => ({
        field: i.path.join("."),
        code: "INVALID_FIELD",
        message: i.message,
      }));
      throw new ValidationError("Please complete all required registration fields.", issues);
    }

    const captcha = await verifyOptionalTurnstileToken(
      typeof raw.captchaToken === "string" ? raw.captchaToken : null
    );
    if (!captcha.verified) {
      throw new ValidationError("Security verification failed. Please retry.");
    }

    const { name, email, phone, password } = parseResult.data;
    const cleanEmail = email.toLowerCase();

    await enforceActionRateLimit({
      namespace: "customer_register",
      keySuffix: cleanEmail,
      limit: 6,
      windowMs: 15 * 60_000,
      message: "Too many registration attempts. Please wait a few minutes before retrying.",
    });

    const existingProfile = await db.profile.findFirst({
      where: { email: cleanEmail },
      select: { id: true },
    });
    if (existingProfile) {
      throw new ConflictError("An account with this email address already exists.");
    }

    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          display_name: name,
          phone,
        },
      },
    });

    if (error) {
      if (isSupabaseServiceUnavailableError(error)) {
        throw new AppError(AUTH_SERVICE_UNAVAILABLE_MESSAGE, "AUTH_SERVICE_UNAVAILABLE", 503);
      }
      if (/already registered/i.test(error.message)) {
        throw new ConflictError("An account with this email address already exists.");
      }
      throw new ValidationError(error.message || "Registration failed.");
    }

    if (!data?.user) {
      throw new AppError("Account creation could not be completed.", "REGISTRATION_FAILED", 500);
    }

    await db.profile.upsert({
      where: { id: data.user.id },
      update: {
        displayName: name,
        phone,
        email: cleanEmail,
        accountStatus: "active",
      },
      create: {
        id: data.user.id,
        displayName: name,
        phone,
        email: cleanEmail,
        accountStatus: "active",
      },
    });

    const requiresEmailConfirmation = !data.session;
    logger.info("Customer account registered", {
      userId: data.user.id,
      requiresEmailConfirmation,
    });

    void trackTrustedServerAnalyticsEvent({
      eventName: "customer_registered",
      userId: data.user.id,
      metadata: { requiresEmailConfirmation },
    });

    return successResponse({
      requiresEmailConfirmation,
      redirectTo: requiresEmailConfirmation ? "/login" : "/customer/account",
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Registers a jeweller owner and initializes their showroom in 'submitted' (or 'not_submitted' draft) / 'pending' state.
 * Remains policy-neutral regarding verification document types (Decisions 01, 13, 23 Open).
 */
export async function registerSellerAction(
  input: unknown
): Promise<ActionResponse<{ shopId: string; shopSlug: string; requiresEmailConfirmation: boolean; redirectTo: string }>> {
  const res = await startJewellerOnboardingAction(input);
  if (!res.success) {
    return res;
  }
  return successResponse({
    shopId: res.data.shopId,
    shopSlug: res.data.shopSlug,
    requiresEmailConfirmation: res.data.requiresEmailConfirmation,
    redirectTo: res.data.redirectTo,
  });
}

/**
 * Authenticates an active user account specifically within an invitation acceptance flow.
 * Allows newly invited users (who do not yet hold any active shop membership) to sign in
 * and proceed to accept their invitation, while keeping `/seller/login` strict.
 */
export async function signInForInvitationAction(
  input: unknown
): Promise<ActionResponse<{ summary: SessionSummary }>> {
  try {
    const inviteSignInSchema = z.object({
      email: z.string().trim().email("Please enter a valid email address."),
      password: z.string().min(1, "Password is required."),
    });

    const parseResult = inviteSignInSchema.safeParse(input);
    if (!parseResult.success) {
      const issues = parseResult.error.issues.map((i) => ({
        field: i.path.join("."),
        code: "INVALID_FIELD",
        message: i.message,
      }));
      throw new ValidationError("Please enter your email and password.", issues);
    }

    const { email, password } = parseResult.data;
    const supabase = await createServerSupabase();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.toLowerCase(),
      password,
    });

    if (error) {
      if (isSupabaseServiceUnavailableError(error)) {
        throw new AppError(AUTH_SERVICE_UNAVAILABLE_MESSAGE, "AUTH_SERVICE_UNAVAILABLE", 503);
      }
      throw new UnauthorizedError("Invalid email or password. Please verify your credentials.");
    }
    if (!data?.user) {
      throw new UnauthorizedError("Invalid email or password. Please verify your credentials.");
    }

    const session = await loadSessionDirectForUser(
      data.user.id,
      data.user.email,
      data.user.phone
    );

    if (!hasActiveAccount(session)) {
      await supabase.auth.signOut();
      throw new ForbiddenError("Your account is suspended or inactive. Contact platform support.");
    }

    return successResponse({
      summary: buildSessionSummary(session),
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Signs out the active Supabase Auth SSR session and clears auth cookies.
 */
export async function signOutAction(): Promise<ActionResponse<{ signedOut: boolean }>> {
  try {
    const supabase = await createServerSupabase();
    await supabase.auth.signOut();
    return successResponse({ signedOut: true });
  } catch (error) {
    logger.error("Sign-out failed", error);
    return errorResponse("SIGNOUT_FAILED", "Could not complete sign out cleanly.");
  }
}

const googleOAuthInitSchema = z.object({
  portal: z.enum(["customer", "seller", "admin"]),
  returnUrl: z.string().optional().nullable(),
  origin: z.string().url().optional(),
});

/**
 * Generates an environment-aware Google OAuth authorization URL through Supabase Auth.
 * Enforces valid portal targets, sanitized return URLs, and server-side secret isolation.
 */
export async function getGoogleOAuthRedirectUrlAction(
  input: unknown
): Promise<ActionResponse<{ url: string }>> {
  try {
    const parsed = googleOAuthInitSchema.parse(input);
    const { portal, returnUrl, origin } = parsed;
    const supabase = await createServerSupabase();

    const baseOrigin =
      origin ||
      process.env.APP_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      "http://localhost:3000";

    const callbackUrl = new URL("/auth/callback", baseOrigin);
    callbackUrl.searchParams.set("portal", portal);
    if (returnUrl) {
      callbackUrl.searchParams.set("returnUrl", returnUrl);
    }

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callbackUrl.toString(),
        queryParams: {
          access_type: "offline",
          prompt: "consent",
        },
      },
    });

    if (error || !data.url) {
      if (isSupabaseServiceUnavailableError(error)) {
        throw new AppError(AUTH_SERVICE_UNAVAILABLE_MESSAGE, "AUTH_SERVICE_UNAVAILABLE", 503);
      }
      throw new AppError(
        error?.message || "Failed to generate Google OAuth authorization URL.",
        "OAUTH_INIT_FAILED",
        500
      );
    }

    return successResponse({ url: data.url });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export interface CustomerProfileData {
  id: string;
  email: string | null;
  displayName: string;
  phone: string | null;
  avatarPath: string | null;
  accountStatus: string;
  provider: "google" | "email";
  createdAt: string;
}

/**
 * Retrieves the profile associated with the currently authenticated customer.
 * Enforces zero-trust: uses session.user.id and cannot query another user's profile.
 * Resiliently heals missing profile if database trigger was delayed.
 */
export async function getCustomerProfileAction(): Promise<ActionResponse<CustomerProfileData>> {
  try {
    const session = await getCurrentSession();
    if (!session || !session.user) {
      return errorResponse("UNAUTHENTICATED", "Please sign in to view your profile.");
    }

    let profile = session.profile;
    if (!profile) {
      const authUser = session.user;
      profile = await db.profile.upsert({
        where: { id: authUser.id },
        update: {},
        create: {
          id: authUser.id,
          email: authUser.email ? authUser.email.toLowerCase().trim() : null,
          phone: authUser.phone || null,
          displayName: authUser.email ? authUser.email.split("@")[0] : "Customer",
          accountStatus: "active",
        },
      });
    }

    const isGoogle = Boolean(
      profile.avatarPath?.includes("googleusercontent.com") ||
      (profile.email && profile.email.endsWith("@gmail.com"))
    );

    return successResponse({
      id: profile.id,
      email: profile.email,
      displayName: profile.displayName || (profile.email ? profile.email.split("@")[0] : "Customer"),
      phone: profile.phone,
      avatarPath: profile.avatarPath,
      accountStatus: profile.accountStatus,
      provider: isGoogle ? "google" : "email",
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    logger.error("Failed to fetch customer profile", error);
    return errorResponse("INTERNAL_ERROR", "Failed to retrieve customer profile.");
  }
}

const updateCustomerProfileSchema = z.object({
  displayName: z.string().trim().min(2, "Name must be at least 2 characters.").max(120).optional(),
  phone: z.string().trim().min(10, "Phone number must be at least 10 digits.").max(20).optional().nullable(),
});

/**
 * Updates editable customer profile fields (displayName, phone).
 * Protected fields (id, email, accountStatus, roles) CANNOT be modified by customers.
 */
export async function updateCustomerProfileAction(
  input: unknown
): Promise<ActionResponse<CustomerProfileData>> {
  try {
    const session = await getCurrentSession();
    if (!session || !session.user) {
      return errorResponse("UNAUTHENTICATED", "Please sign in to update your profile.");
    }

    if (session.profile?.accountStatus !== "active") {
      return errorResponse("ACCOUNT_INACTIVE", "Your account is not active.");
    }

    const parsed = updateCustomerProfileSchema.parse(input);

    const updated = await db.profile.update({
      where: { id: session.user.id },
      data: {
        ...(parsed.displayName !== undefined ? { displayName: parsed.displayName } : {}),
        ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
      },
    });

    const isGoogle = Boolean(
      updated.avatarPath?.includes("googleusercontent.com") ||
      (updated.email && updated.email.endsWith("@gmail.com"))
    );

    return successResponse({
      id: updated.id,
      email: updated.email,
      displayName: updated.displayName || "Customer",
      phone: updated.phone,
      avatarPath: updated.avatarPath,
      accountStatus: updated.accountStatus,
      provider: isGoogle ? "google" : "email",
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("VALIDATION_ERROR", error.issues[0]?.message || "Invalid profile data.");
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

const passwordRecoveryRequestSchema = z.object({
  email: z.string().trim().email("Please enter a valid registered email address."),
  portal: z.enum(["customer", "seller", "admin"]).default("customer"),
  origin: z.string().url().optional(),
  website: z.string().optional(),
});

/**
 * Initiates a portal-scoped password recovery email via Supabase Auth without
 * leaking whether the account exists (non-enumerating generic confirmation).
 */
export async function requestPasswordRecoveryAction(
  input: unknown
): Promise<ActionResponse<{ sent: boolean; message: string; loginPath: string }>> {
  try {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    assertHoneypotClean(raw.website, "password_recovery");

    const parsed = passwordRecoveryRequestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Enter a valid email address.");
    }

    const { email, portal, origin } = parsed.data;
    const cleanEmail = email.toLowerCase();

    await enforceActionRateLimit({
      namespace: "password_recovery",
      keySuffix: cleanEmail,
      limit: 5,
      windowMs: 15 * 60_000,
      message: "Too many recovery requests. Please wait a few minutes before trying again.",
    });

    const baseOrigin =
      origin ||
      process.env.APP_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      "http://localhost:3000";

    const redirectUrl = new URL("/auth/callback", baseOrigin);
    redirectUrl.searchParams.set("portal", portal);
    redirectUrl.searchParams.set("type", "recovery");

    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: redirectUrl.toString(),
    });

    if (error) {
      if (isSupabaseServiceUnavailableError(error)) {
        throw new AppError(AUTH_SERVICE_UNAVAILABLE_MESSAGE, "AUTH_SERVICE_UNAVAILABLE", 503);
      }
      logger.warn("Password recovery dispatch warning", {
        portal,
        reason: error.message,
      });
    } else {
      logger.info("Password recovery requested", { portal });
    }

    const loginPath = portal === "seller" ? "/seller/login" : portal === "admin" ? "/admin/login" : "/login";

    return successResponse({
      sent: true,
      loginPath,
      message:
        "If an active account matches that email address, a password reset link has been sent to your inbox.",
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

const completeRecoverySchema = z
  .object({
    password: z
      .string()
      .min(6, "New password must be at least 6 characters.")
      .max(128, "Password must be at most 128 characters."),
    confirmPassword: z.string().min(6, "Please confirm your new password."),
    portal: z.enum(["customer", "seller", "admin"]).default("customer"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

/**
 * Updates the user's password within a verified Supabase recovery session and
 * returns them safely to the corresponding portal login screen.
 */
export async function completePasswordRecoveryAction(
  input: unknown
): Promise<ActionResponse<{ redirectTo: string }>> {
  try {
    const parsed = completeRecoverySchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid password reset input.");
    }

    const { password, portal } = parsed.data;
    const supabase = await createServerSupabase();
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError || !userData?.user) {
      throw new UnauthorizedError(
        "Your password recovery link has expired or is invalid. Please request a fresh recovery link."
      );
    }

    const { error: updateErr } = await supabase.auth.updateUser({ password });
    if (updateErr) {
      throw new ValidationError(updateErr.message || "Could not update password.");
    }

    const session = await loadSessionDirectForUser(
      userData.user.id,
      userData.user.email,
      userData.user.phone
    );
    if (portal === "admin" && validateAdminAccess(session).allowed) {
      await db.auditLog.create({
        data: {
          actorId: userData.user.id,
          actorRole: session.platformRoles[0] ?? "admin",
          action: "admin.password.recovered",
          entityType: "profile",
          entityId: userData.user.id,
          reason: "Administrator completed password recovery reset",
        },
      });
    }

    await supabase.auth.signOut();

    const redirectTo =
      portal === "seller" ? "/seller/login" : portal === "admin" ? "/admin/login" : "/login";

    return successResponse({ redirectTo });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
