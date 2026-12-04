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

export const OAUTH_FAILURE_REASON_MESSAGES: Record<string, string> = {
  provider_error:
    "Google or Supabase Auth rejected the OAuth callback. Verify Supabase Auth Google provider credentials and Authorized Redirect URI (https://<project-ref>.supabase.co/auth/v1/callback).",
  code_exchange:
    "Could not verify the Google sign-in code. Ensure your live domain/auth/callback is added to Supabase Authentication -> URL Configuration -> Redirect URLs and retry from your canonical domain.",
  db_sync:
    "Google authenticated your account, but syncing your profile with the database failed. Check Vercel DATABASE_URL (Supavisor pooler port 6543) and verify all SQL migrations are applied to your Cloud database.",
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
