import { z } from "zod";

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"], {
    errorMap: () => ({ message: "NODE_ENV is strictly required and must be 'development', 'test', or 'production'" }),
  }),
  APP_URL: z.string().url("APP_URL must be a valid URL").optional(),
  DATABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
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

