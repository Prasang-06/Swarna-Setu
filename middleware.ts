import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export type RouteAccessCategory =
  | "public"
  | "auth_entry"
  | "customer_protected"
  | "seller_protected"
  | "admin_protected";

/**
 * Pure route classifier to support clean unit testing and deterministic policy enforcement.
 * Enforces zero-trust route boundaries across exact root portal paths and subpaths.
 */
export function classifyRoute(pathname: string): RouteAccessCategory {
  // Public authentication entry points
  if (
    pathname === "/customer/login" ||
    pathname === "/customer/register" ||
    pathname === "/seller/login" ||
    pathname === "/seller/register" ||
    pathname === "/admin/login"
  ) {
    return "auth_entry";
  }

  // Customer protected portal zones (exact root paths and nested subpaths)
  if (
    pathname === "/customer" ||
    pathname.startsWith("/customer/") ||
    pathname === "/account" ||
    pathname.startsWith("/account/")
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
 * Next.js Root Middleware:
 * 1. Synchronizes and refreshes Supabase session tokens via HTTP-only cookies.
 * 2. Enforces zero-trust route guards across Customer, Jeweller, and Admin portals.
 */
export async function middleware(request: NextRequest) {
  const { supabaseResponse, user } = await updateSession(request);
  const pathname = request.nextUrl.pathname;
  const routeCategory = classifyRoute(pathname);

  // If unauthenticated and attempting to access a protected zone, redirect to appropriate login
  if (!user) {
    if (routeCategory === "customer_protected") {
      const loginUrl = new URL("/customer/login", request.url);
      loginUrl.searchParams.set("returnUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (routeCategory === "seller_protected") {
      const loginUrl = new URL("/seller/login", request.url);
      loginUrl.searchParams.set("returnUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (routeCategory === "admin_protected") {
      const loginUrl = new URL("/admin/login", request.url);
      loginUrl.searchParams.set("returnUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return supabaseResponse;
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
