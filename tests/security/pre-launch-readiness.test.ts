import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockUpdateSession = vi.hoisted(() => vi.fn());
const mockGetCurrentSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/middleware", () => ({
  updateSession: mockUpdateSession,
}));

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getCurrentSession: mockGetCurrentSession,
  };
});

import manifest from "@/app/manifest";
import robots from "@/app/robots";
import { POST as trackAnalyticsPost } from "@/app/api/analytics/track/route";
import { ConsentGoogleAnalytics } from "@/components/analytics/consent-google-analytics";
import {
  ClientTrackEventSchema,
  sanitizeAnalyticsMetadata,
} from "@/lib/analytics/events";
import { getDefaultCookiePreferences } from "@/lib/consent/cookie-consent";
import {
  assertHoneypotClean,
  enforceDuplicatePayloadThrottle,
} from "@/lib/security/anti-spam";
import { buildContentSecurityPolicy, applySecurityHeaders } from "@/lib/security/headers";
import { resetRateLimiterStore } from "@/lib/security/rate-limiter";
import { getSiteUrl } from "@/lib/seo/config";
import {
  buildHomeMetadata,
  buildLegalMetadata,
  buildRootLayoutMetadata,
} from "@/lib/seo/metadata";
import { getXRobotsTagForPath, middleware } from "@/middleware";

describe("AURIVON — Pre-Launch Readiness, SEO, Security, Theme & Analytics Suite", () => {
  const envSnapshot = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimiterStore();
    mockUpdateSession.mockImplementation(async () => ({
      supabaseResponse: NextResponse.next(),
      user: null,
    }));
    mockGetCurrentSession.mockResolvedValue(null);
  });

  afterEach(() => {
    process.env = { ...envSnapshot };
    resetRateLimiterStore();
  });

  describe("Module A: SEO, Manifest, Robots, OG Previews & Assets", () => {
    it("defaults getSiteUrl to https://aurivon.in in production when unset while preserving localhost in dev", () => {
      expect(getSiteUrl({ NODE_ENV: "production" })).toBe("https://aurivon.in");
      expect(getSiteUrl({ NODE_ENV: "development" })).toBe("http://localhost:3000");
      expect(getSiteUrl({ NODE_ENV: "production", APP_URL: "https://aurivon.in/" })).toBe(
        "https://aurivon.in"
      );
    });

    it("includes public assets on disk (favicon, PNG icons, apple touch icon, OG fallback card)", () => {
      const pubDir = path.resolve(__dirname, "../../public");
      for (const file of [
        "favicon.svg",
        "favicon.ico",
        "icon-192.png",
        "icon-512.png",
        "apple-touch-icon.png",
        "og-aurivon.png",
      ]) {
        const fullPath = path.join(pubDir, file);
        expect(fs.existsSync(fullPath)).toBe(true);
        expect(fs.statSync(fullPath).size).toBeGreaterThan(100);
      }
    });

    it("configures robots.txt disallows including /checkout, /auth/, and internal APIs", () => {
      const r = robots();
      const firstRule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
      const disallows = Array.isArray(firstRule.disallow)
        ? firstRule.disallow
        : [firstRule.disallow];
      expect(disallows).toContain("/admin/");
      expect(disallows).toContain("/seller/");
      expect(disallows).toContain("/customer/");
      expect(disallows).toContain("/account/");
      expect(disallows).toContain("/checkout/");
      expect(disallows).toContain("/auth/");
      expect(disallows).toContain("/api/analytics/");
      expect(disallows).toContain("/api/payments/");
      expect(r.sitemap).toMatch(/\/sitemap\.xml$/);
    });

    it("configures PWA manifest and AURIVON OpenGraph/Twitter fallback cards cleanly", () => {
      const m = manifest();
      expect(m.icons).toEqual([
        { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ]);

      const homeMeta = buildHomeMetadata("https://aurivon.in");
      expect(JSON.stringify(homeMeta.openGraph)).toContain("https://aurivon.in/og-aurivon.png");
      expect(JSON.stringify(homeMeta.twitter)).toContain("https://aurivon.in/og-aurivon.png");

      const legalMeta = buildLegalMetadata({
        slug: "privacy",
        title: "Privacy Policy",
        description: "AURIVON privacy details.",
        siteUrl: "https://aurivon.in",
      });
      expect(JSON.stringify(legalMeta.openGraph)).toContain("https://aurivon.in/og-aurivon.png");

      const rootMeta = buildRootLayoutMetadata({ NODE_ENV: "production" });
      expect(rootMeta.manifest).toBe("/manifest.webmanifest");
      expect(JSON.stringify(rootMeta.icons)).toContain("/apple-touch-icon.png");
    });
  });

  describe("Module B: HTTPS Redirects, CSP, HSTS & Anti-Spam", () => {
    it("redirects production HTTP and www.aurivon.in requests to https://aurivon.in while preserving http://localhost", async () => {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.APP_URL;
      delete process.env.NEXT_PUBLIC_APP_URL;

      const httpReq = new NextRequest("http://aurivon.in/category/gold", {
        headers: { host: "aurivon.in", "x-forwarded-proto": "http" },
      });
      const httpRes = await middleware(httpReq);
      expect(httpRes.status).toBe(308);
      expect(httpRes.headers.get("location")).toBe("https://aurivon.in/category/gold");
      expect(httpRes.headers.get("Strict-Transport-Security")).toContain("max-age=31536000");

      const wwwReq = new NextRequest("https://www.aurivon.in/search?q=rings", {
        headers: { host: "www.aurivon.in", "x-forwarded-proto": "https" },
      });
      const wwwRes = await middleware(wwwReq);
      expect(wwwRes.status).toBe(308);
      expect(wwwRes.headers.get("location")).toBe("https://aurivon.in/search?q=rings");

      const wwwCallbackReq = new NextRequest("https://www.aurivon.in/auth/callback?code=sample", {
        headers: { host: "www.aurivon.in", "x-forwarded-proto": "https" },
      });
      const wwwCallbackRes = await middleware(wwwCallbackReq);
      expect(wwwCallbackRes.status).toBe(200);

      const localReq = new NextRequest("http://localhost:3000/category/gold", {
        headers: { host: "localhost:3000" },
      });
      const localRes = await middleware(localReq);
      expect(localRes.status).toBe(200);
      expect(localRes.headers.get("Strict-Transport-Security")).toBeNull();
    });

    it("applies CSP supporting Supabase/Google OAuth while blocking framing and adds X-Robots-Tag to /checkout", () => {
      const csp = buildContentSecurityPolicy({ isProduction: true, includeHsts: true });
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("https://*.supabase.co");
      expect(csp).toContain("https://accounts.google.com");
      expect(csp).toContain("upgrade-insecure-requests");

      const res = applySecurityHeaders(NextResponse.next(), undefined, {
        includeHsts: false,
        isProduction: false,
      });
      expect(res.headers.get("Content-Security-Policy")).toBeTruthy();
      expect(res.headers.get("Strict-Transport-Security")).toBeNull();

      expect(getXRobotsTagForPath("/checkout")).toBe("noindex, nofollow");
      expect(getXRobotsTagForPath("/auth/callback")).toBe("noindex, nofollow");
    });

    it("enforces cookie consent opt-in defaults and blocks GA scripts prior to consent", () => {
      const defaults = getDefaultCookiePreferences();
      expect(defaults.essential).toBe(true);
      expect(defaults.analytics).toBe(false);
      expect(defaults.marketing).toBe(false);

      const gaBeforeConsent = renderToStaticMarkup(
        createElement(ConsentGoogleAnalytics, { measurementId: "G-TEST123456" })
      );
      expect(gaBeforeConsent).toBe("");
    });

    it("rejects filled honeypot fields and bursts of duplicate submissions", () => {
      expect(() => assertHoneypotClean("https://spam-bot.example", "test")).toThrow();
      expect(() => assertHoneypotClean("", "test")).not.toThrow();

      expect(() =>
        enforceDuplicatePayloadThrottle("unit_spam_test", ["user-1", "payload-a"], 60_000)
      ).not.toThrow();
      expect(() =>
        enforceDuplicatePayloadThrottle("unit_spam_test", ["user-1", "payload-a"], 60_000)
      ).toThrow();
    });
  });

  describe("Module D: Analytics Integrity, Data Minimization & Server-Event Protection", () => {
    it("scrubs sensitive PII/secret keys from analytics metadata", () => {
      const clean = sanitizeAnalyticsMetadata({
        path: "/product/silver-jhumka",
        trafficSource: "search",
        deviceCategory: "mobile",
        email: "customer@example.com",
        phone: "9876543210",
        password: "secret",
        pan: "ABCDE1234F",
        noteWithEmail: "contact john@example.com for details",
      });

      expect(clean).toEqual({
        path: "/product/silver-jhumka",
        trafficSource: "search",
        deviceCategory: "mobile",
      });
    });

    it("blocks clients from spoofing server-only conversion/payment events via /api/analytics/track", async () => {
      expect(
        ClientTrackEventSchema.safeParse({
          eventName: "payment_verified",
        }).success
      ).toBe(false);

      expect(
        ClientTrackEventSchema.safeParse({
          eventName: "order_confirmed",
        }).success
      ).toBe(false);

      const req = new Request("http://localhost:3000/api/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.5" },
        body: JSON.stringify({
          eventName: "payment_verified",
          metadata: { amount: 99999 },
        }),
      });
      const resp = await trackAnalyticsPost(req);
      expect(resp.status).toBe(400);
    });
  });
});
