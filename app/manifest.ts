import type { MetadataRoute } from "next";
import { SEO_DEFAULTS } from "@/lib/seo/config";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SEO_DEFAULTS.defaultTitle,
    short_name: SEO_DEFAULTS.siteName,
    description: SEO_DEFAULTS.defaultDescription,
    start_url: "/",
    display: "standalone",
    background_color: "#FAF8F5",
    theme_color: "#B38738",
    icons: [
      {
        src: "/favicon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}

