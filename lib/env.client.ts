import { z } from "zod";

export const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url("NEXT_PUBLIC_APP_URL must be a valid URL").optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL").optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

/**
 * Direct static property reference ensures Next.js build-time AST replacement
 * works reliably in browser client components.
 */
function getStaticClientEnv(): Record<string, string | undefined> {
  return {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

/**
 * Pure client validator accepting injected input for independent testing.
 */
export function validateClientEnv(rawEnv: Record<string, string | undefined> = getStaticClientEnv()): ClientEnv {
  // Explicitly extract only NEXT_PUBLIC_ keys to guarantee zero secret leakage
  const filteredInput = {
    NEXT_PUBLIC_APP_URL: rawEnv.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: rawEnv.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: rawEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };

  const result = clientEnvSchema.safeParse(filteredInput);

  if (!result.success) {
    const errorMessages = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    console.error(`[CRITICAL] Client environment configuration invalid: ${errorMessages}`);
    throw new Error(`[CRITICAL] Client configuration error: ${errorMessages}`);
  }

  return result.data;
}

export function getClientEnv(): ClientEnv {
  return validateClientEnv(getStaticClientEnv());
}

