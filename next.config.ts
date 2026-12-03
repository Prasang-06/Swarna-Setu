import type { NextConfig } from "next";
import { validateServerEnv } from "./lib/env.server";

// Execute server environment validation immediately during startup/build evaluation
validateServerEnv();

const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
  { protocol: "https", hostname: "images.unsplash.com" },
  { protocol: "http", hostname: "127.0.0.1" },
  { protocol: "http", hostname: "localhost" },
];

if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
  try {
    const supabaseUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
    if (supabaseUrl.protocol === "https:" || supabaseUrl.protocol === "http:") {
      remotePatterns.push({
        protocol: supabaseUrl.protocol.replace(":", "") as "https" | "http",
        hostname: supabaseUrl.hostname,
      });
    }
  } catch {
    // Validated separately by validateClientEnv
  }
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "32mb",
    },
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns,
  },
};

export default nextConfig;
