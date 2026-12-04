import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { applySecurityHeaders } from "@/lib/security/headers";
import { resolveCorrelationId, CORRELATION_HEADER } from "@/lib/security/correlation";
import { getSiteUrl } from "@/lib/seo/config";

export type RouteAccessCategory =
  | "public"
  | "auth_entry"
  | "customer_protected"
  | "seller_protected"
  | "admin_protected";

function isLocalhostHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname.endsWith(".localhost")
  );
}

/**
 * Pure route classifier to support clean unit testing and deterministic policy enforcement.
 * Enforces zero-trust route boundaries across exact root portal paths and subpaths.
 */
export function classifyRoute(pathname: string): RouteAccessCategory {
  // Public authentication entry points
  if (
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/customer/login" ||
    pathname === "/customer/register" ||
    pathname === "/seller/login" ||
    pathname === "/seller/register" ||
    pathname === "/seller/accept-invite" ||
    pathname === "/admin/login"
  ) {
    return "auth_entry";
  }

  // Customer protected portal zones (exact root paths and nested subpaths)
  if (
    pathname === "/customer" ||
    pathname.startsWith("/customer/") ||
    pathname === "/account" ||
    pathname.startsWith("/account/") ||
    pathname === "/checkout" ||
    pathname.startsWith("/checkout/") ||
    pathname === "/custom-request" ||
    pathname.startsWith("/custom-request/")
  ) {
    return "customer_protected";
  }

  // Seller protected portal zones (exact root paths and nested subpaths)
  if (pathname === "/seller" || pathname.startsWith("/seller/")) {
    return "seller_protected";
  }

  // Admin protected portal zones (exact root paths and nested subpaths)
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return "admin_protected";
  }

  // Everything else is public (browse catalogue, products, shops, legal, home)
  return "public";
}

/**
 * Resolves the `X-Robots-Tag` header value for non-indexable portal, auth, private API,
 * and utility comparison routes. Returns null for indexable public routes.
 */
export function getXRobotsTagForPath(pathname: string): string | null {
  const category = classifyRoute(pathname);
  if (category !== "public") {
    return "noindex, nofollow";
  }
  if (pathname === "/checkout" || pathname.startsWith("/checkout/")) {
    return "noindex, nofollow";
  }
  if (pathname === "/auth" || pathname.startsWith("/auth/")) {
    return "noindex, nofollow";
  }
  if (pathname === "/api/kyc" || pathname.startsWith("/api/kyc/")) {
    return "noindex, nofollow";
  }
  if (pathname === "/api/engagement" || pathname.startsWith("/api/engagement/")) {
    return "noindex, nofollow";
  }
  if (pathname === "/compare" || pathname.startsWith("/compare/")) {
    return "noindex, follow";
  }
  if (pathname === "/search" || pathname.startsWith("/search/")) {
    return "noindex, follow";
  }
  return null;
}

function applyRobotsHeader(response: NextResponse, pathname: string): NextResponse {
  const tag = getXRobotsTagForPath(pathname);
  if (tag) {
    response.headers.set("X-Robots-Tag", tag);
  }
  return response;
}

/**
 * Next.js Root Middleware:
 * 1. Synchronizes and refreshes Supabase session tokens via HTTP-only cookies.
 * 2. Enforces zero-trust route guards across Customer, Jeweller, and Admin portals.
 * 3. Applies `X-Robots-Tag` headers on non-indexable portal, auth, and private routes.
 * 4. Injects request correlation ID and platform HTTP defensive security headers.
 */
export async function middleware(request: NextRequest) {
  const correlationId = resolveCorrelationId(request.headers);
  const isProduction = process.env.NODE_ENV === "production";
  const requestHostHeader =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.host;
  const hostname = requestHostHeader.split(":")[0].toLowerCase();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
  const effectiveProto = forwardedProto || request.nextUrl.protocol.replace(":", "").toLowerCase();
  const isLocal = isLocalhostHostname(hostname);

  // Enforce HTTPS & canonical apex host redirect (`www.aurivon.in` -> `aurivon.in`) in production only,
  // preserving `http://localhost` cleanly for local development and testing.
  if (isProduction && !isLocal) {
    let canonicalHost = "aurivon.in";
    try {
      const configuredHost = new URL(getSiteUrl()).hostname.toLowerCase();
      canonicalHost = isLocalhostHostname(configuredHost) ? "aurivon.in" : configuredHost;
    } catch {
      canonicalHost = "aurivon.in";
    }

    const isWwwVariant = hostname === `www.${canonicalHost}`;
    const isAuthCallback = request.nextUrl.pathname.startsWith("/auth/callback");
    if (effectiveProto !== "https" || (isWwwVariant && !isAuthCallback)) {
      const targetUrl = request.nextUrl.clone();
      targetUrl.protocol = "https:";
      targetUrl.hostname = canonicalHost;
      targetUrl.port = "";
      const redirectRes = NextResponse.redirect(targetUrl, 308);
      redirectRes.headers.set(CORRELATION_HEADER, correlationId);
      return applySecurityHeaders(redirectRes, undefined, {
        includeHsts: true,
        isProduction: true,
      });
    }
  }

  const { supabaseResponse, user } = await updateSession(request);
  const pathname = request.nextUrl.pathname;

  // Belt-and-suspenders OAuth safeguard: if any external IdP redirect ever lands on '/'
  // with an OAuth authorization `code`, route it cleanly into `/auth/callback` BEFORE browser
  // storefront hydration can silently exchange it in a customer context.
  if (pathname === "/" && request.nextUrl.searchParams.has("code")) {
    const callbackUrl = request.nextUrl.clone();
    callbackUrl.pathname = "/auth/callback";
    const forwardRes = applyRobotsHeader(NextResponse.redirect(callbackUrl, 307), "/auth/callback");
    forwardRes.headers.set(CORRELATION_HEADER, correlationId);
    return applySecurityHeaders(forwardRes, undefined, {
      includeHsts: isProduction && !isLocal && effectiveProto === "https",
      isProduction,
    });
  }

  const fullReturnPath = `${pathname}${request.nextUrl.search}`;
  const routeCategory = classifyRoute(pathname);

  let response: NextResponse;

  // If unauthenticated and attempting to access a protected zone, redirect to appropriate login
  if (!user) {
    if (routeCategory === "customer_protected") {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("returnUrl", fullReturnPath);
      response = applyRobotsHeader(NextResponse.redirect(loginUrl), pathname);
    } else if (routeCategory === "seller_protected") {
      const loginUrl = new URL("/seller/login", request.url);
      loginUrl.searchParams.set("returnUrl", fullReturnPath);
      response = applyRobotsHeader(NextResponse.redirect(loginUrl), pathname);
    } else if (routeCategory === "admin_protected") {
      const loginUrl = new URL("/admin/login", request.url);
      loginUrl.searchParams.set("returnUrl", fullReturnPath);
      response = applyRobotsHeader(NextResponse.redirect(loginUrl), pathname);
    } else {
      response = applyRobotsHeader(supabaseResponse, pathname);
    }
  } else {
    response = applyRobotsHeader(supabaseResponse, pathname);
  }

  // Inject correlation ID for end-to-end tracing
  response.headers.set(CORRELATION_HEADER, correlationId);

  // Apply platform-wide HTTP security headers & CSP (HSTS strictly over production HTTPS)
  return applySecurityHeaders(response, undefined, {
    includeHsts: isProduction && !isLocal && effectiveProto === "https",
    isProduction,
  });
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - Images/media files (.svg, .png, .jpg, .jpeg, .gif, .webp)
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
