import type { MetadataRoute } from "next";
import { buildCanonicalUrl } from "@/lib/seo/canonical";
import { getSiteUrl } from "@/lib/seo/config";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/api/media/"],
        disallow: [
          "/login",
          "/register",
          "/forgot-password",
          "/reset-password",
          "/admin",
          "/admin/",
          "/seller",
          "/seller/",
          "/customer",
          "/customer/",
          "/account",
          "/account/",
          "/checkout",
          "/checkout/",
          "/auth/",
          "/custom-request",
          "/custom-request/",
          "/compare",
          "/api/kyc",
          "/api/kyc/",
          "/api/engagement",
          "/api/engagement/",
          "/api/analytics",
          "/api/analytics/",
          "/api/payments",
          "/api/payments/",
          "/api/fulfilment",
          "/api/fulfilment/",
          "/api/notifications",
          "/api/notifications/",
          "/api/subscriptions",
          "/api/subscriptions/",
        ],
      },
    ],
    sitemap: buildCanonicalUrl("/sitemap.xml", siteUrl),
  };
}

