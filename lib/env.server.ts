import { z } from "zod";

const optionalTrimmedString = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
  z.string().trim().min(1).optional()
);

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"], {
    errorMap: () => ({
      message: "NODE_ENV is strictly required and must be 'development', 'test', or 'production'",
    }),
  }),
  APP_URL: z.string().url("APP_URL must be a valid URL").optional(),
  DATABASE_URL: optionalTrimmedString,
  DIRECT_URL: optionalTrimmedString,
  POSTGRES_URL: optionalTrimmedString,
  POSTGRES_PRISMA_URL: optionalTrimmedString,
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: optionalTrimmedString,
  SUPABASE_PUBLISHABLE_KEY: optionalTrimmedString,
  SUPABASE_SERVICE_ROLE_KEY: optionalTrimmedString,
  SUPABASE_SECRET_KEY: optionalTrimmedString,
  PAYMENT_PROVIDER_KEY: optionalTrimmedString,
  PAYMENT_PROVIDER_SECRET: optionalTrimmedString,
  PAYMENT_WEBHOOK_SECRET: optionalTrimmedString,
  COURIER_WEBHOOK_SECRET: optionalTrimmedString,
  CRON_SECRET: optionalTrimmedString,
  GOLD_RATE_PROVIDER_CODE: z.string().trim().min(1).optional(),
  GOLD_RATE_PROVIDER_ENABLED: z.enum(["true", "false"]).optional(),
  GOLD_RATE_PUBLIC_DISPLAY_LICENSE_CONFIRMED: z.enum(["true", "false"]).optional(),
  GOLD_RATE_PROVIDER_BASE_URL: z.string().url().optional(),
  GOLD_RATE_PROVIDER_API_KEY: z.string().min(1).optional(),
  GOLD_RATE_PROVIDER_TIMEOUT_MS: z.string().regex(/^\d+$/).optional(),
  KYC_MAX_FILE_BYTES: z.string().regex(/^\d+$/).optional(),
  KYC_MAX_DOCUMENTS_PER_SHOP: z.string().regex(/^\d+$/).optional(),
  TEAM_INVITE_EXPIRY_HOURS: z.string().regex(/^\d+$/).optional(),
  TEAM_INVITE_FROM_EMAIL: z.string().email().optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  SMTP_HOST: z.string().min(1).optional(),
  GOOGLE_SITE_VERIFICATION: optionalTrimmedString,
  BING_SITE_VERIFICATION: optionalTrimmedString,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Validates server environment variables.
 * Injected rawEnv allows pure unit testing without depending on host process.env.
 */
export function validateServerEnv(rawEnv: Record<string, string | undefined> = process.env): ServerEnv {
  const result = serverEnvSchema.safeParse(rawEnv);

  if (!result.success) {
    const errorMessages = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");

    // Never log secret values — only structured error keys
    console.error(`[CRITICAL] Server environment configuration invalid: ${errorMessages}`);

    // Fail-fast in all execution paths if configuration is invalid
    throw new Error(`[CRITICAL] Server startup blocked. Invalid environment: ${errorMessages}`);
  }

  return result.data;
}

export function getServerEnv(): ServerEnv {
  return validateServerEnv(process.env);
}
