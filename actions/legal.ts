"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentSession } from "@/lib/auth/session";
import { AppError, ValidationError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import {
  assertHoneypotClean,
  enforceActionRateLimit,
  enforceDuplicatePayloadThrottle,
  verifyOptionalTurnstileToken,
} from "@/lib/security/anti-spam";
import { resolveClientIp } from "@/lib/security/rate-limiter";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";

const privacyIntakeSchema = z.object({
  requestType: z.enum(["access", "correction", "deletion"]),
  name: z.string().trim().min(2, "Full name is required.").max(120),
  phone: z.string().trim().min(10, "Valid mobile number is required.").max(20),
  email: z.string().trim().email("Please enter a valid email address.").or(z.literal("")).optional(),
  details: z.string().trim().max(2000).optional(),
  website: z.string().optional(),
  captchaToken: z.string().optional(),
});

const grievanceIntakeSchema = z.object({
  nature: z.string().trim().min(2, "Nature of grievance is required.").max(120),
  name: z.string().trim().min(2, "Full name is required.").max(120),
  phone: z.string().trim().min(10, "Valid contact number is required.").max(20),
  email: z.string().trim().email("Please enter a valid email address.").or(z.literal("")).optional(),
  description: z.string().trim().min(10, "Please describe the issue (at least 10 characters).").max(2500),
  website: z.string().optional(),
  captchaToken: z.string().optional(),
});

async function safeIp(): Promise<string | null> {
  try {
    return resolveClientIp(await headers());
  } catch {
    return null;
  }
}

export async function submitPrivacyRequestAction(
  input: unknown
): Promise<ActionResponse<{ referenceId: string; receivedAt: string; requestType: string }>> {
  try {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    assertHoneypotClean(raw.website, "legal_privacy_request");

    const parsed = privacyIntakeSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Please complete all required privacy request fields."
      );
    }

    const captcha = await verifyOptionalTurnstileToken(parsed.data.captchaToken);
    if (!captcha.verified) {
      throw new ValidationError("Security verification failed. Please retry.");
    }

    await enforceActionRateLimit({
      namespace: "legal_privacy",
      keySuffix: parsed.data.phone.slice(-6),
      limit: 5,
      windowMs: 15 * 60_000,
      message: "Too many privacy requests submitted recently. Please wait before trying again.",
    });

    enforceDuplicatePayloadThrottle("legal_privacy", [
      parsed.data.requestType,
      parsed.data.phone,
      parsed.data.details,
    ]);

    const session = await getCurrentSession().catch(() => null);
    const referenceId = `PRV-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const receivedAt = new Date().toISOString();
    const clientIp = await safeIp();

    await db.auditLog.create({
      data: {
        actorId: session?.user?.id ?? null,
        actorRole: session ? "authenticated_user" : "public_visitor",
        action: "legal.privacy_request.submitted",
        entityType: "privacy_request",
        entityId: referenceId,
        reason: `DPDP data request (${parsed.data.requestType}) submitted via Privacy & Data Rights desk`,
        afterState: {
          referenceId,
          requestType: parsed.data.requestType,
          hasEmail: Boolean(parsed.data.email),
          hasDetails: Boolean(parsed.data.details),
          receivedAt,
        },
        ipAddress: clientIp,
      },
    });

    logger.info("Privacy request intake persisted", {
      referenceId,
      requestType: parsed.data.requestType,
    });

    return successResponse({
      referenceId,
      receivedAt,
      requestType: parsed.data.requestType,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    logger.error("Failed to record privacy request", err);
    return errorResponse(
      "INTAKE_UNAVAILABLE",
      "Could not record your request right now. Please try again shortly."
    );
  }
}

export async function submitGrievanceTicketAction(
  input: unknown
): Promise<
  ActionResponse<{
    ticketNumber: string;
    acknowledgedAt: string;
    deadlineAt: string;
    nature: string;
  }>
> {
  try {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    assertHoneypotClean(raw.website, "legal_grievance_ticket");

    const parsed = grievanceIntakeSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Please complete all required grievance fields."
      );
    }

    const captcha = await verifyOptionalTurnstileToken(parsed.data.captchaToken);
    if (!captcha.verified) {
      throw new ValidationError("Security verification failed. Please retry.");
    }

    await enforceActionRateLimit({
      namespace: "legal_grievance",
      keySuffix: parsed.data.phone.slice(-6),
      limit: 5,
      windowMs: 15 * 60_000,
      message: "Too many grievance submissions recently. Please wait before trying again.",
    });

    enforceDuplicatePayloadThrottle("legal_grievance", [
      parsed.data.nature,
      parsed.data.phone,
      parsed.data.description,
    ]);

    const session = await getCurrentSession().catch(() => null);
    const now = new Date();
    const deadline = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const ticketNumber = `GRV-${now.getTime().toString().slice(-6)}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const clientIp = await safeIp();

    await db.auditLog.create({
      data: {
        actorId: session?.user?.id ?? null,
        actorRole: session ? "authenticated_user" : "public_visitor",
        action: "legal.grievance_ticket.submitted",
        entityType: "grievance_ticket",
        entityId: ticketNumber,
        reason: `Grievance logged (${parsed.data.nature}) via Grievance Redressal Desk`,
        afterState: {
          ticketNumber,
          nature: parsed.data.nature,
          acknowledgedAt: now.toISOString(),
          deadlineAt: deadline.toISOString(),
        },
        ipAddress: clientIp,
      },
    });

    logger.info("Grievance ticket persisted", {
      ticketNumber,
      nature: parsed.data.nature,
    });

    return successResponse({
      ticketNumber,
      acknowledgedAt: now.toISOString(),
      deadlineAt: deadline.toISOString(),
      nature: parsed.data.nature,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return errorResponse(err.code, err.message, err.issues);
    }
    logger.error("Failed to record grievance ticket", err);
    return errorResponse(
      "INTAKE_UNAVAILABLE",
      "Could not log your grievance ticket right now. Please try again shortly."
    );
  }
}
