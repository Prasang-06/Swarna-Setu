import { NextRequest, NextResponse } from "next/server";
import { processSubscriptionRenewals } from "@/lib/subscriptions/service";
import { getCurrentSession, hasPlatformRole } from "@/lib/auth/session";
import { validateAdminAccess } from "@/lib/auth/guards";
import { logger } from "@/lib/logger";

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const cronSecret =
      process.env.CRON_SECRET ||
      (process.env.NODE_ENV !== "production" ? "aurivon_dev_cron_secret" : "");
    const isCronAuthorized = Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;

    if (!isCronAuthorized) {
      const session = await getCurrentSession();
      const isAdmin =
        validateAdminAccess(session).allowed &&
        (hasPlatformRole(session, "super_admin") ||
          hasPlatformRole(session, "platform.admin") ||
          hasPlatformRole(session, "finance_admin"));

      if (!isAdmin) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const result = await processSubscriptionRenewals();
    logger.info("Subscription renewal worker executed successfully", result);

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    logger.error("Error executing subscription renewal worker", {
      error: String(err),
    });
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

