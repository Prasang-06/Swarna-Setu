// =============================================================================
// AURIVON — MODULE 13 + PRE-LAUNCH: HTTP SECURITY HEADERS & CSP SPECIFICATION
// =============================================================================

import { NextResponse } from "next/server";

export const SECURITY_HEADERS: Record<string, string> = {
  // Prevent MIME-sniffing
  "X-Content-Type-Options": "nosniff",

  // Prevent clickjacking / framing
  "X-Frame-Options": "DENY",

  // Control referrer information leakage
  "Referrer-Policy": "strict-origin-when-cross-origin",

  // Restrict access to sensitive browser capabilities
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",

  // Legacy XSS filter protection
  "X-XSS-Protection": "1; mode=block",
};

export interface SecurityHeaderOptions {
  /** Apply HSTS strictly when serving HTTPS in production (never break HTTP localhost). */
  includeHsts?: boolean;
  /** Allow localhost / 127.0.0.1 connections in non-production environments. */
  isProduction?: boolean;
}

export function buildContentSecurityPolicy(options: SecurityHeaderOptions = {}): string {
  const isProduction = options.isProduction ?? process.env.NODE_ENV === "production";
  const includeHsts = options.includeHsts ?? false;
  const localDevOrigins = isProduction ? "" : " http://127.0.0.1:* http://localhost:*";

  const directives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src 'self' data: blob: https://images.unsplash.com https://*.supabase.co https://www.google-analytics.com${localDevOrigins}`,
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.google-analytics.com https://region1.google-analytics.com https://challenges.cloudflare.com${localDevOrigins}`,
    "frame-src 'self' https://challenges.cloudflare.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
  ];

  if (isProduction && includeHsts) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

/**
 * Applies platform-wide defensive security headers and CSP to any NextResponse object.
 */
export function applySecurityHeaders(
  response: NextResponse,
  additionalHeaders?: Record<string, string>,
  options: SecurityHeaderOptions = {}
): NextResponse {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(key, value);
  }

  response.headers.set("Content-Security-Policy", buildContentSecurityPolicy(options));

  if (options.includeHsts) {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload"
    );
  }

  if (additionalHeaders) {
    for (const [key, value] of Object.entries(additionalHeaders)) {
      response.headers.set(key, value);
    }
  }

  return response;
}
