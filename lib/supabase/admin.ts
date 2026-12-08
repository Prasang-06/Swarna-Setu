import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Privileged Supabase Admin Client powered by the Service Role Key.
 * Bypasses Row-Level Security (RLS) for backend administration, seeding, and automated verification.
 * 
 * STRICT SECURITY INVARIANT:
 * This client must NEVER be imported or executed in client-side code or browser bundles.
 * Enforced at build time via "server-only" and at runtime via window detection.
 */
export function createAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("[SECURITY VIOLATION] createAdminClient cannot be invoked in browser contexts.");
  }

  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim() ||
    (process.env.NODE_ENV === "production" ? "" : "http://127.0.0.1:54321");
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("[CONFIGURATION ERROR] SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for admin client initialization.");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
