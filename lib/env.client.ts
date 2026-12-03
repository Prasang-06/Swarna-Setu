import { z } from "zod";
import { GA4_MEASUREMENT_ID_REGEX } from "@/lib/seo/config";

const optionalGaMeasurementId = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
  z
    .string()
    .trim()
    .regex(
      GA4_MEASUREMENT_ID_REGEX,
      "NEXT_PUBLIC_GA_MEASUREMENT_ID must match GA4 format (e.g. G-XXXXXXXXXX)"
    )
    .optional()
);

export const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url("NEXT_PUBLIC_APP_URL must be a valid URL").optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL").optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  NEXT_PUBLIC_GA_MEASUREMENT_ID: optionalGaMeasurementId,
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
    NEXT_PUBLIC_GA_MEASUREMENT_ID: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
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
    NEXT_PUBLIC_GA_MEASUREMENT_ID: rawEnv.NEXT_PUBLIC_GA_MEASUREMENT_ID,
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
