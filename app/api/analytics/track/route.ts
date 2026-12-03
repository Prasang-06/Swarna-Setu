import { NextResponse } from "next/server";
import {
  ClientTrackEventSchema,
  trackAnalyticsEvent,
} from "@/lib/analytics/events";
import { getCurrentSession } from "@/lib/auth/session";
import { checkRateLimit, resolveClientIp } from "@/lib/security/rate-limiter";
import { applySecurityHeaders } from "@/lib/security/headers";

export async function POST(req: Request) {
  try {
    // 1. Enforce rate limiting: max 60 event tracks per minute per IP
    const clientIp = resolveClientIp(req.headers as unknown as Headers);
    const rateLimit = checkRateLimit(`analytics:track:${clientIp}`, 60, 60_000);

    if (!rateLimit.success) {
      const resp = NextResponse.json(
        { error: "Too many analytics tracking requests. Please slow down." },
        {
          status: 429,
          headers: {
            "Retry-After": Math.ceil((rateLimit.resetAt - Date.now()) / 1000).toString(),
            "X-RateLimit-Limit": rateLimit.limit.toString(),
            "X-RateLimit-Remaining": rateLimit.remaining.toString(),
            "X-RateLimit-Reset": rateLimit.resetAt.toString(),
          },
        }
      );
      return applySecurityHeaders(resp);
    }

    const json = await req.json();
    const parsed = ClientTrackEventSchema.safeParse(json);

    if (!parsed.success) {
      const resp = NextResponse.json(
        { error: "Invalid event payload", details: parsed.error.format() },
        { status: 400 }
      );
      return applySecurityHeaders(resp);
    }

    // Never trust client-supplied userId; bind strictly from verified SSR session
    const session = await getCurrentSession();
    const eventPayload = {
      ...parsed.data,
      userId: session?.user?.id ?? null,
    };

    const success = await trackAnalyticsEvent(eventPayload);
    const resp = NextResponse.json({ success });
    return applySecurityHeaders(resp);
  } catch (error) {
    console.error("[POST /api/analytics/track] Error:", error);
    const resp = NextResponse.json({ error: "Failed to record event" }, { status: 500 });
    return applySecurityHeaders(resp);
  }
}
