import { createBrowserClient } from "@supabase/ssr";

/**
 * Creates a browser-side Supabase client for interactive client components.
 * Configured with NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.
 * Never holds service role keys or elevated credentials.
 */
export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseAnonKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("[CONFIGURATION ERROR] NEXT_PUBLIC_SUPABASE_ANON_KEY is required in production.");
    }
    if (process.env.NODE_ENV === "test" || process.env.VITEST) {
      // Offline vitest harness fallback with safe non-secret test token
      return createBrowserClient(supabaseUrl, "test-anon-key-offline-only");
    }
    throw new Error("[CONFIGURATION ERROR] NEXT_PUBLIC_SUPABASE_ANON_KEY is required for Supabase client initialization.");
  }

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}
