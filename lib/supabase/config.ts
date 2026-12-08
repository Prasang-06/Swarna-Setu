export const SUPABASE_CONFIG_FRIENDLY_MESSAGE =
  "Sign-in is not yet connected for this deployment. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel Project Settings -> Environment Variables and redeploy.";

/**
 * Checks whether public Supabase client environment variables are populated.
 * Uses direct static process.env property access so Next.js client bundles
 * receive build-time inlined values reliably.
 */
export function isSupabasePublicConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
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

export const OAUTH_FAILURE_REASON_MESSAGES: Record<string, string> = {
  provider_error:
    "Google or Supabase Auth rejected the OAuth callback. Verify the Supabase Auth Google provider credentials and Authorized Redirect URI (https://<project-ref>.supabase.co/auth/v1/callback).",
  pkce_verifier_missing:
    "Your browser sign-in verification cookie was missing when returning from Google (often caused by domain switching between www/apex/preview URLs or blocked cookies). Ensure your live domain/auth/callback is configured and try again.",
  code_exchange:
    "Could not exchange the Google authorization code for a session. Ensure your live domain/auth/callback is listed in Supabase Authentication -> URL Configuration -> Redirect URLs and try again.",
  db_config_missing:
    "Google verified your identity, but this deployment is missing DATABASE_URL. Configure Vercel DATABASE_URL (Supabase pooler) and redeploy.",
  db_unreachable:
    "Google verified your identity, but the application could not connect to PostgreSQL. Verify Vercel DATABASE_URL (Supavisor port 6543 with SSL) and network settings.",
  db_migration_missing:
    "Google verified your identity, but database tables required for profiles/roles are missing or out of date. Apply Prisma/SQL migrations to your hosted database.",
  db_sync:
    "Google authenticated your account, but syncing your profile with the database failed. Check Vercel DATABASE_URL and database schema status.",
  config_missing: SUPABASE_CONFIG_FRIENDLY_MESSAGE,
};

export function resolveOAuthErrorDisplay(
  errorCode: string | null | undefined,
  reasonCode: string | null | undefined,
  map: Record<string, string>,
  fallbackMessage: string
): string {
  if (!errorCode) return "";
  if (errorCode === "oauth_failed" && reasonCode && OAUTH_FAILURE_REASON_MESSAGES[reasonCode]) {
    return OAUTH_FAILURE_REASON_MESSAGES[reasonCode];
  }
  return map[errorCode] || fallbackMessage;
}
