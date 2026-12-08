import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Resolves the PostgreSQL connection string at runtime, supporting Vercel's
 * auto-provisioned `POSTGRES_PRISMA_URL` / `POSTGRES_URL` when `DATABASE_URL`
 * has not been mirrored separately. Prisma CLI tools (`prisma migrate`) still
 * expect `DATABASE_URL` during schema deployment.
 */
export function resolveRuntimeDatabaseUrl(
  rawEnv: Record<string, string | undefined> = process.env
): string | undefined {
  return (
    rawEnv.DATABASE_URL?.trim() ||
    rawEnv.POSTGRES_PRISMA_URL?.trim() ||
    rawEnv.POSTGRES_URL?.trim() ||
    undefined
  );
}

const runtimeDatabaseUrl = resolveRuntimeDatabaseUrl();

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(runtimeDatabaseUrl ? { datasourceUrl: runtimeDatabaseUrl } : {}),
    log:
      process.env.NODE_ENV === 'development'
        ? ['query', 'error', 'warn']
        : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = db;
}

