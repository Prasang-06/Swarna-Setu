import { NextRequest, NextResponse } from "next/server";
import { processOutboxQueue } from "@/lib/notifications/service";
import { resolveEffectivePlatformPermissions } from "@/lib/admin/permissions";
import { getCurrentSession } from "@/lib/auth/session";

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;

    let authorized = false;

    // 1. Check Bearer token against CRON_SECRET if configured
    if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
      authorized = true;
    }

    // 2. Alternatively check for an authenticated platform admin
    if (!authorized) {
      const session = await getCurrentSession();
      if (session && session.profile?.accountStatus === "active") {
        const perms = await resolveEffectivePlatformPermissions(session);
        if (
          perms.has("platform.admin") ||
          perms.has("notifications.manage") ||
          session.platformRoles?.includes("super_admin")
        ) {
          authorized = true;
        }
      }
    }

    // 3. In non-production development without CRON_SECRET, permit local trigger
    if (!authorized && process.env.NODE_ENV !== "production" && !cronSecret) {
      authorized = true;
    }

    if (!authorized) {
      return NextResponse.json(
        { error: "Unauthorized. Missing valid CRON_SECRET or administrative authority." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const batchSize = typeof body.batchSize === "number" ? body.batchSize : 25;
    const maxAttempts = typeof body.maxAttempts === "number" ? body.maxAttempts : 3;

    const result = await processOutboxQueue({ batchSize, maxAttempts });

    return NextResponse.json({
      success: true,
      result,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Outbox processing failed",
      },
      { status: 500 }
    );
  }
}
