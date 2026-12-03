export const SUPABASE_CONFIG_FRIENDLY_MESSAGE =
  "Sign-in is not yet connected for this deployment. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel Project Settings -> Environment Variables and redeploy.";

/**
 * Checks whether public Supabase client environment variables are populated.
 * Uses direct static process.env property access so Next.js client bundles
 * receive build-time inlined values reliably.
 */
export function isSupabasePublicConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return Boolean(url && anonKey);
}

/**
 * Normalizes raw internal Supabase configuration errors into a safe, actionable message.
 */
export function normalizeSupabaseConfigError(err: unknown): string | null {
  if (err instanceof Error && err.message.includes("[CONFIGURATION ERROR]")) {
    return SUPABASE_CONFIG_FRIENDLY_MESSAGE;
  }
  return null;
}
