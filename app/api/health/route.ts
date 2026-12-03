// =============================================================================
// AURIVON — MODULE 13: PLATFORM HEALTH & RELIABILITY PROBE
// =============================================================================

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { applySecurityHeaders } from "@/lib/security/headers";
import { resolveCorrelationId, CORRELATION_HEADER } from "@/lib/security/correlation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const correlationId = resolveCorrelationId(req.headers);
  const startTime = Date.now();

  try {
    // Perform database liveness and readiness probe
    await db.$queryRawUnsafe("SELECT 1");
    const dbLatencyMs = Date.now() - startTime;

    const response = NextResponse.json(
      {
        status: "healthy",
        database: "connected",
        dbLatencyMs,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          [CORRELATION_HEADER]: correlationId,
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );

    return applySecurityHeaders(response);
  } catch (error) {
    const response = NextResponse.json(
      {
        status: "unhealthy",
        database: "disconnected",
        error: error instanceof Error ? error.message : "Database connection failed",
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: {
          [CORRELATION_HEADER]: correlationId,
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );

    return applySecurityHeaders(response);
  }
}
