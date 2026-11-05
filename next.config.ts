import type { NextConfig } from "next";
import { validateServerEnv } from "./lib/env.server";

// Execute server environment validation immediately during startup/build evaluation
validateServerEnv();
const nextConfig: NextConfig = { reactStrictMode: true };
export default nextConfig;
