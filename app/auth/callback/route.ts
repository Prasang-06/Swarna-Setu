import { NextResponse } from "next/server";
import { createClient as createServerSupabase, type SetCookieItem } from "@/lib/supabase/server";
import { normalizeSupabaseConfigError } from "@/lib/supabase/config";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  loadSessionDirectForUser,
  type PortalType,
} from "@/actions/auth";
import {
  hasActiveAccount,
  sanitizeReturnUrl,
} from "@/lib/auth/session";
import {
  validateCustomerAccess,
  validateSellerAccess,
  validateAdminAccess,
} from "@/lib/auth/guards";

function classifyCallbackDbError(err: unknown): {
  reason: "config_missing" | "db_config_missing" | "db_unreachable" | "db_migration_missing" | "db_sync";
  prismaCode: string | null;
} {
  if (normalizeSupabaseConfigError(err)) {
    return { reason: "config_missing", prismaCode: null };
  }
  const errObj = (err && typeof err === "object" ? err : {}) as {
    code?: unknown;
    message?: unknown;
  };
  const prismaCode = typeof errObj.code === "string" ? errObj.code : null;
  const msg = typeof errObj.message === "string" ? errObj.message : "";

  if (/Environment variable not found:\s*DATABASE_URL/i.test(msg)) {
    return { reason: "db_config_missing", prismaCode };
  }
  if (
    prismaCode === "P1000" ||
    prismaCode === "P1001" ||
    prismaCode === "P1017" ||
    /can't reach database server|econnrefused|enotfound|etimedout|prepared statement/i.test(msg)
  ) {
    return { reason: "db_unreachable", prismaCode };
  }
  if (
    prismaCode === "P2021" ||
    prismaCode === "P2022" ||
    /relation .* does not exist|column .* does not exist/i.test(msg)
  ) {
    return { reason: "db_migration_missing", prismaCode };
  }
  return { reason: "db_sync", prismaCode };
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const isHttps = requestUrl.protocol === "https:";
  const requestOrigin = requestUrl.origin;
  const code = requestUrl.searchParams.get("code");
  const flowType = requestUrl.searchParams.get("type");
  const oauthError = requestUrl.searchParams.get("error");
  const oauthErrorDescription = requestUrl.searchParams.get("error_description");

  let cookieStore: any = null;
  try {
    cookieStore = await cookies();
  } catch {
    // Outside active Next.js request context (e.g. in Vitest runner)
    cookieStore = null;
  }

  let incomingCookieNames: string[] = [];
  try {
    incomingCookieNames =
      cookieStore?.getAll?.()?.map((c: any) => String(c?.name ?? "")) ?? [];
  } catch {
    incomingCookieNames = [];
  }
  const hasPkceVerifierCookie = incomingCookieNames.some(
    (name) => name.startsWith("sb-") && name.includes("code-verifier")
  );

  const cookiePortal = cookieStore?.get?.("aurivon_oauth_portal")?.value;
  const hasPortalIntentCookie = Boolean(cookiePortal);
  const cookieReturnUrl = cookieStore?.get?.("aurivon_oauth_return_url")?.value;
  const returnUrl = requestUrl.searchParams.get("returnUrl") || cookieReturnUrl || null;
  const inferredPortal = returnUrl?.startsWith("/admin")
    ? "admin"
    : returnUrl?.startsWith("/seller")
    ? "seller"
    : null;
  const rawPortal =
    requestUrl.searchParams.get("portal") || cookiePortal || inferredPortal || "customer";
  const portal: PortalType = ["customer", "seller", "admin"].includes(rawPortal)
    ? (rawPortal as PortalType)
    : "customer";

  // Determine portal-specific fallback login path
  const loginBase = portal === "customer" ? "/login" : `/${portal}/login`;

  const cookiesToSetLater: SetCookieItem[] = [];

  function buildRedirect(
    destinationUrl: string | URL,
    options: { purgeSessionCookies?: boolean } = {}
  ): NextResponse {
    const res = NextResponse.redirect(new URL(destinationUrl, request.url));
    // Always clear one-shot OAuth portal-intent cookies after callback completes
    res.cookies.set("aurivon_oauth_portal", "", { maxAge: 0, path: "/", ...(isHttps ? { secure: true } : {}) });
    res.cookies.set("aurivon_oauth_return_url", "", { maxAge: 0, path: "/", ...(isHttps ? { secure: true } : {}) });

    if (options.purgeSessionCookies) {
      const namesToPurge = new Set<string>();
      for (const item of cookiesToSetLater) {
        if (item.name.startsWith("sb-")) namesToPurge.add(item.name);
      }
      if (cookieStore?.getAll) {
        try {
          cookieStore.getAll().forEach((c: any) => {
            if (typeof c?.name === "string" && c.name.startsWith("sb-")) {
              namesToPurge.add(c.name);
            }
          });
        } catch {
          // Ignore in test contexts
        }
      }
      for (const cookieName of namesToPurge) {
        res.cookies.set(cookieName, "", { maxAge: 0, path: "/" });
      }
      return res;
    }

    // Explicitly attach all session cookies set during exchangeCodeForSession
    cookiesToSetLater.forEach(({ name, value, options: cookieOpts }) => {
      res.cookies.set(name, value, { path: "/", ...(cookieOpts || {}) });
    });
    // Ensure existing non-verifier Supabase auth cookies in cookieStore are carried forward safely
    if (cookieStore?.getAll) {
      try {
        cookieStore.getAll().forEach((c: any) => {
          if (
            typeof c?.name === "string" &&
            c.name.startsWith("sb-") &&
            !c.name.includes("code-verifier") &&
            !cookiesToSetLater.some((k) => k.name === c.name)
          ) {
            res.cookies.set(c.name, c.value, {
              path: "/",
              sameSite: "lax",
              ...(isHttps ? { secure: true } : {}),
            });
          }
        });
      } catch {
        // Ignore in test contexts
      }
    }
    return res;
  }

  // 1. Handle user cancellation or provider rejection
  if (oauthError) {
    logger.warn("Google OAuth callback returned provider error", {
      stage: "provider_error",
      error: oauthError,
      description: oauthErrorDescription,
      portal,
      requestOrigin,
    });
    const errorParam = oauthError === "access_denied" ? "oauth_cancelled" : "oauth_failed";
    const redirectUrl = new URL(loginBase, request.url);
    redirectUrl.searchParams.set("error", errorParam);
    if (errorParam === "oauth_failed") {
      redirectUrl.searchParams.set("reason", "provider_error");
    }
    if (returnUrl) redirectUrl.searchParams.set("returnUrl", returnUrl);
    return buildRedirect(redirectUrl);
  }

  // 2. Validate authorization code presence
  if (!code) {
    logger.warn("Google OAuth callback invoked without authorization code", {
      stage: "missing_code",
      portal,
      requestOrigin,
      pkceVerifierPresent: hasPkceVerifierCookie,
      portalIntentPresent: hasPortalIntentCookie,
    });
    const redirectUrl = new URL(loginBase, request.url);
    redirectUrl.searchParams.set("error", "oauth_missing_code");
    return buildRedirect(redirectUrl);
  }

  try {
    const supabase = await createServerSupabase((item) => {
      cookiesToSetLater.push(item);
    });

    // 3. Exchange authorization code for persistent Supabase SSR cookies
    const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

    if (exchangeError || !data?.user) {
      const exErrObj = (exchangeError && typeof exchangeError === "object" ? exchangeError : {}) as {
        code?: unknown;
        status?: unknown;
        message?: unknown;
      };
      const exMsg = typeof exErrObj.message === "string" ? exErrObj.message : "";
      const isMissingVerifier =
        !hasPkceVerifierCookie || /code verifier|non-empty/i.test(exMsg);
      const failureReason = isMissingVerifier ? "pkce_verifier_missing" : "code_exchange";

      logger.error("Failed to exchange OAuth code for session", exchangeError, {
        stage: failureReason,
        portal,
        requestOrigin,
        pkceVerifierPresent: hasPkceVerifierCookie,
        portalIntentPresent: hasPortalIntentCookie,
        exchangeErrorCode: typeof exErrObj.code === "string" ? exErrObj.code : null,
        exchangeErrorStatus: typeof exErrObj.status === "number" ? exErrObj.status : null,
      });
      const redirectUrl = new URL(loginBase, request.url);
      redirectUrl.searchParams.set("error", "oauth_failed");
      redirectUrl.searchParams.set("reason", failureReason);
      return buildRedirect(redirectUrl, { purgeSessionCookies: true });
    }

    const authUser = data.user;
    const userEmail = authUser.email?.toLowerCase().trim() || null;
    const metadata = authUser.user_metadata || {};
    const googleName =
      (metadata.full_name as string) ||
      (metadata.name as string) ||
      (userEmail ? userEmail.split("@")[0] : "AURIVON Member");
    const googleAvatar =
      (metadata.avatar_url as string) ||
      (metadata.picture as string) ||
      null;

    // 4. Ensure public.profiles record exists without overwriting verified profile fields
    // or bypassing suspended/inactive account restrictions.
    let profile;
    let session;
    try {
      const existingProfile = await db.profile.findUnique({
        where: { id: authUser.id },
      });

      if (existingProfile && existingProfile.accountStatus !== "active") {
        logger.warn("Suspended account blocked at Google OAuth callback", {
          userId: authUser.id,
          accountStatus: existingProfile.accountStatus,
        });
        await supabase.auth.signOut();
        const redirectUrl = new URL(loginBase, request.url);
        redirectUrl.searchParams.set("error", "account_inactive");
        return buildRedirect(redirectUrl, { purgeSessionCookies: true });
      }

      if (!existingProfile) {
        profile = await db.profile.upsert({
          where: { id: authUser.id },
          update: {},
          create: {
            id: authUser.id,
            email: userEmail,
            displayName: googleName,
            avatarPath: googleAvatar,
            accountStatus: "active",
          },
        });
      } else {
        const shouldFillEmail = Boolean(userEmail && !existingProfile.email);
        const shouldFillAvatar = Boolean(googleAvatar && !existingProfile.avatarPath);
        const shouldFillName = Boolean(
          googleName &&
            (!existingProfile.displayName ||
              existingProfile.displayName === userEmail?.split("@")[0])
        );

        if (shouldFillEmail || shouldFillAvatar || shouldFillName) {
          profile = await db.profile.update({
            where: { id: authUser.id },
            data: {
              ...(shouldFillEmail ? { email: userEmail } : {}),
              ...(shouldFillAvatar ? { avatarPath: googleAvatar } : {}),
              ...(shouldFillName ? { displayName: googleName } : {}),
            },
          });
        } else {
          profile = existingProfile;
        }
      }

      // 5. Enforce account status (Suspension / Inactivity Check)
      if (profile.accountStatus !== "active") {
        logger.warn("Suspended account blocked at Google OAuth callback", {
          userId: authUser.id,
          accountStatus: profile.accountStatus,
        });
        await supabase.auth.signOut();
        const redirectUrl = new URL(loginBase, request.url);
        redirectUrl.searchParams.set("error", "account_inactive");
        return buildRedirect(redirectUrl, { purgeSessionCookies: true });
      }

      // 6. Load authoritative session state from database
      session = await loadSessionDirectForUser(
        authUser.id,
        authUser.email,
        authUser.phone
      );
    } catch (dbErr: unknown) {
      const dbDiag = classifyCallbackDbError(dbErr);
      logger.error("Database profile sync failed during Google OAuth callback", dbErr, {
        stage: dbDiag.reason,
        portal,
        requestOrigin,
        prismaCode: dbDiag.prismaCode,
      });
      const redirectUrl = new URL(loginBase, request.url);
      redirectUrl.searchParams.set("error", "oauth_failed");
      redirectUrl.searchParams.set("reason", dbDiag.reason);
      return buildRedirect(redirectUrl, { purgeSessionCookies: true });
    }

    if (!hasActiveAccount(session)) {
      await supabase.auth.signOut();
      const redirectUrl = new URL(loginBase, request.url);
      redirectUrl.searchParams.set("error", "account_inactive");
      return buildRedirect(redirectUrl, { purgeSessionCookies: true });
    }

    // 6b. Handle password recovery links exchanged via /auth/callback?type=recovery&portal=...
    if (flowType === "recovery") {
      const recoveryUrl = new URL("/reset-password", request.url);
      recoveryUrl.searchParams.set("portal", portal);
      return buildRedirect(recoveryUrl);
    }

    // 7. Role-Based Access Control and Portal Authorization
    if (portal === "admin") {
      const decision = validateAdminAccess(session);
      if (!decision.allowed) {
        logger.warn("Unauthorized Google OAuth user denied Admin Portal access", {
          userId: authUser.id,
          email: userEmail,
        });
        await supabase.auth.signOut();
        const redirectUrl = new URL("/admin/login", request.url);
        redirectUrl.searchParams.set("error", "forbidden");
        return buildRedirect(redirectUrl, { purgeSessionCookies: true });
      }

      // Record administrative audit trail for OAuth sign-in
      const actorRole = session.platformRoles.includes("founder_ceo")
        ? "founder_ceo"
        : session.platformRoles.includes("founder_cto")
        ? "founder_cto"
        : session.platformRoles[0] ?? "admin";
      await db.auditLog.create({
        data: {
          actorId: authUser.id,
          actorRole,
          action: "admin.session.login_oauth",
          entityType: "profile",
          entityId: authUser.id,
          reason: "Administrator authenticated into Central Governance Console via Google OAuth",
        },
      });

      const destination = sanitizeReturnUrl(returnUrl, "/admin/dashboard");
      return buildRedirect(destination);
    }

    if (portal === "seller") {
      const decision = validateSellerAccess(session);
      if (decision.allowed) {
        const hasDraftOnboarding =
          session.shopMemberships.some((m) => m.status === "active") &&
          session.shopMemberships
            .filter((m) => m.status === "active")
            .every((m) => m.shop.verificationStatus === "not_submitted");

        const defaultSellerUrl = hasDraftOnboarding ? "/seller/onboarding" : "/seller/dashboard";
        const destination = sanitizeReturnUrl(returnUrl, defaultSellerUrl);
        return buildRedirect(destination);
      }

      // If user has no active showroom membership, prevent direct showroom access
      // and redirect to verified onboarding (they cannot bypass KYC onboarding)
      logger.info("OAuth user without showroom membership redirected to seller onboarding", {
        userId: authUser.id,
      });
      return buildRedirect("/seller/onboarding");
    }

    // Default Customer Portal routing
    const customerDecision = validateCustomerAccess(session);
    if (!customerDecision.allowed) {
      await supabase.auth.signOut();
      const redirectUrl = new URL("/login", request.url);
      redirectUrl.searchParams.set("error", "forbidden");
      return buildRedirect(redirectUrl, { purgeSessionCookies: true });
    }

    const destination = sanitizeReturnUrl(returnUrl, "/customer/account");
    return buildRedirect(destination);
  } catch (err: unknown) {
    const isConfig = Boolean(normalizeSupabaseConfigError(err));
    logger.error("Unhandled error in Google OAuth callback", err, {
      stage: isConfig ? "config_missing" : "code_exchange",
      portal,
      requestOrigin,
      pkceVerifierPresent: hasPkceVerifierCookie,
    });
    const redirectUrl = new URL(loginBase, request.url);
    redirectUrl.searchParams.set("error", "oauth_failed");
    redirectUrl.searchParams.set(
      "reason",
      isConfig ? "config_missing" : "code_exchange"
    );
    return buildRedirect(redirectUrl, { purgeSessionCookies: true });
  }
}
