"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createClient as createServerSupabase } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  assertAuthenticatedUser,
  assertOperationPermission,
} from "@/lib/auth/action-auth";
import { isShopOwner } from "@/lib/auth/session";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import {
  AUTH_SERVICE_UNAVAILABLE_MESSAGE,
  isSupabaseServiceUnavailableError,
  mapDatabaseError,
} from "@/lib/errors/db-error-mapper";
import { logger } from "@/lib/logger";
import {
  assertHoneypotClean,
  enforceActionRateLimit,
  verifyOptionalTurnstileToken,
} from "@/lib/security/anti-spam";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";
import {
  kycDocumentMetadataSchema,
  mapZodIssuesToFieldIssues,
  registerSellerInputSchema,
  shopOnboardingDraftSchema,
  shopOnboardingSubmitSchema,
  startAuthenticatedOnboardingSchema,
  type BusinessEntityType,
  type KycDocumentType,
} from "@/lib/onboarding/schemas";
import {
  maskComplianceIdentifier,
  PRIVATE_KYC_BUCKET,
  validateKycFileBuffer,
  type KycUploadPolicy,
} from "@/lib/onboarding/kyc-policy";
import { getKycUploadPolicy } from "@/lib/onboarding/policy-loader";
import type {
  KycDocumentDTO,
  OnboardingApplicationDTO,
  ShopOnboardingWorkspaceDTO,
} from "@/lib/onboarding/types";

const EDITABLE_VERIFICATION_STATUSES = new Set(["not_submitted", "submitted", "rejected"]);
const SUBMITTABLE_VERIFICATION_STATUSES = new Set(["not_submitted", "rejected"]);

function generateUniqueShopSlug(shopName: string): string {
  const base = shopName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const suffix = Math.random().toString(36).substring(2, 7);
  return `${base || "showroom"}-${suffix}`;
}

function serializeApplication(app: {
  id: string;
  shopId: string;
  currentStep: number;
  applicationState: string;
  legalBusinessName: string | null;
  tradeDisplayName: string;
  businessEntityType: string | null;
  gstin: string | null;
  pan: string | null;
  bisHallmarkLicense: string | null;
  bisHallmarkAuthority: string | null;
  bisHallmarkValidUntil: Date | null;
  registeredAddressLine1: string | null;
  registeredAddressLine2: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  contactPersonName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  websiteUrl: string | null;
  businessSummary: string | null;
  onboardingNotes: string | null;
  declarationAccepted: boolean;
  declarationAcceptedAt: Date | null;
  draftSavedAt: Date;
  submittedAt: Date | null;
}): OnboardingApplicationDTO {
  return {
    id: app.id,
    shopId: app.shopId,
    currentStep: app.currentStep,
    applicationState: app.applicationState,
    legalBusinessName: app.legalBusinessName,
    tradeDisplayName: app.tradeDisplayName,
    businessEntityType: (app.businessEntityType as BusinessEntityType | null) ?? null,
    gstin: app.gstin,
    pan: app.pan,
    bisHallmarkLicense: app.bisHallmarkLicense,
    bisHallmarkAuthority: app.bisHallmarkAuthority,
    bisHallmarkValidUntil: app.bisHallmarkValidUntil
      ? app.bisHallmarkValidUntil.toISOString().slice(0, 10)
      : null,
    registeredAddressLine1: app.registeredAddressLine1,
    registeredAddressLine2: app.registeredAddressLine2,
    locality: app.locality,
    city: app.city,
    state: app.state,
    pincode: app.pincode,
    contactPersonName: app.contactPersonName,
    contactPhone: app.contactPhone,
    contactEmail: app.contactEmail,
    websiteUrl: app.websiteUrl,
    businessSummary: app.businessSummary,
    onboardingNotes: app.onboardingNotes,
    declarationAccepted: app.declarationAccepted,
    declarationAcceptedAt: app.declarationAcceptedAt ? app.declarationAcceptedAt.toISOString() : null,
    draftSavedAt: app.draftSavedAt.toISOString(),
    submittedAt: app.submittedAt ? app.submittedAt.toISOString() : null,
  };
}

function serializeDocument(doc: {
  id: string;
  shopId: string;
  applicationId: string | null;
  documentType: string;
  documentTitle: string | null;
  documentReference: string | null;
  storageBucket: string;
  retrievalPath: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  status: string;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}): KycDocumentDTO {
  return {
    id: doc.id,
    shopId: doc.shopId,
    applicationId: doc.applicationId,
    documentType: doc.documentType as KycDocumentType,
    documentTitle: doc.documentTitle,
    documentReference: doc.documentReference,
    storageBucket: doc.storageBucket,
    retrievalPath: doc.retrievalPath,
    originalFileName: doc.originalFileName,
    mimeType: doc.mimeType,
    fileSizeBytes: doc.fileSizeBytes,
    sha256Checksum: doc.sha256Checksum,
    status: (doc.status === "archived" ? "archived" : "uploaded") as "uploaded" | "archived",
    notes: doc.notes,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

async function ensurePrivateKycBucket(policy: KycUploadPolicy) {
  const supabaseAdmin = createAdminClient();
  const { data: bucket } = await supabaseAdmin.storage.getBucket(PRIVATE_KYC_BUCKET);

  if (!bucket) {
    const { error } = await supabaseAdmin.storage.createBucket(PRIVATE_KYC_BUCKET, {
      public: false,
      fileSizeLimit: Math.max(policy.maxFileSizeBytes, 5 * 1024 * 1024),
      allowedMimeTypes: [...policy.allowedMimeTypes],
    });
    if (error && !/already exists/i.test(error.message)) {
      throw new AppError(
        `Private KYC storage bucket initialization failed: ${error.message}`,
        "STORAGE_INIT_FAILED",
        500
      );
    }
  }
}

async function assertNoDuplicateComplianceIdentifiers(
  client: Pick<typeof db, "shopOnboardingApplication">,
  params: { gstin?: string | null; pan?: string | null; excludeShopId?: string }
) {
  if (params.gstin) {
    const existingGstin = await client.shopOnboardingApplication.findFirst({
      where: {
        gstin: { equals: params.gstin, mode: "insensitive" },
        applicationState: { not: "rejected" },
        ...(params.excludeShopId ? { shopId: { not: params.excludeShopId } } : {}),
      },
      select: { shopId: true },
    });
    if (existingGstin) {
      throw new ConflictError(
        "A showroom onboarding application with this GSTIN already exists on AURIVON.",
        [
          {
            field: "gstin",
            code: "DUPLICATE_GSTIN",
            message: "This GSTIN is already associated with another showroom application.",
          },
        ]
      );
    }
  }

  if (params.pan) {
    const existingPan = await client.shopOnboardingApplication.findFirst({
      where: {
        pan: { equals: params.pan, mode: "insensitive" },
        applicationState: { not: "rejected" },
        ...(params.excludeShopId ? { shopId: { not: params.excludeShopId } } : {}),
      },
      select: { shopId: true },
    });
    if (existingPan) {
      throw new ConflictError(
        "A showroom onboarding application with this PAN already exists on AURIVON.",
        [
          {
            field: "pan",
            code: "DUPLICATE_PAN",
            message: "This PAN is already associated with another showroom application.",
          },
        ]
      );
    }
  }
}

function mapOnboardingPrismaConflict(error: unknown): AppError | null {
  const errObj = error as { code?: string; message?: string; meta?: { target?: unknown } } | null;
  if (!errObj) return null;

  const msg = errObj.message || "";
  if (errObj.code === "P2002" || /duplicate key/i.test(msg)) {
    if (/gstin/i.test(msg)) {
      return new ConflictError(
        "A showroom application with this GSTIN is already registered.",
        [{ field: "gstin", code: "DUPLICATE_GSTIN", message: "This GSTIN is already registered." }]
      );
    }
    if (/pan/i.test(msg)) {
      return new ConflictError(
        "A showroom application with this PAN is already registered.",
        [{ field: "pan", code: "DUPLICATE_PAN", message: "This PAN is already registered." }]
      );
    }
  }
  return null;
}

/**
 * Atomically registers a jeweller applicant (Supabase Auth + Profile + Shop +
 * ShopOnboardingApplication + Owner Membership + StatusHistory + AuditLog).
 * Rolls back the created Supabase Auth user cleanly if the PostgreSQL transaction fails.
 */
export async function startJewellerOnboardingAction(
  input: unknown
): Promise<
  ActionResponse<{
    shopId: string;
    shopSlug: string;
    verificationStatus: string;
    sellingStatus: string;
    requiresEmailConfirmation: boolean;
    redirectTo: string;
  }>
> {
  try {
    const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    assertHoneypotClean(raw.website, "seller_registration");

    const parsed = registerSellerInputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ValidationError(
        "Please review the highlighted showroom onboarding fields.",
        mapZodIssuesToFieldIssues(parsed.error)
      );
    }

    const captcha = await verifyOptionalTurnstileToken(
      typeof raw.captchaToken === "string" ? raw.captchaToken : null
    );
    if (!captcha.verified) {
      throw new ValidationError("Security verification failed. Please retry.");
    }

    await enforceActionRateLimit({
      namespace: "seller_register",
      keySuffix: parsed.data.email.toLowerCase().trim(),
      limit: 5,
      windowMs: 15 * 60_000,
      message: "Too many showroom registration attempts. Please wait a few minutes before retrying.",
    });

    const {
      ownerName,
      email,
      phone,
      shopName,
      legalName,
      businessEntityType,
      locality,
      address,
      city,
      state,
      pincode,
      gstin,
      pan,
      bisHallmarkLicense,
      password,
      submitImmediately,
    } = parsed.data;

    const cleanEmail = email.toLowerCase().trim();

    // Pre-check email and unique compliance identifiers before touching Supabase Auth
    const existingProfile = await db.profile.findFirst({
      where: { email: { equals: cleanEmail, mode: "insensitive" } },
      select: { id: true },
    });
    if (existingProfile) {
      throw new ConflictError(
        "An account with this business email address already exists. Sign in to continue onboarding.",
        [
          {
            field: "email",
            code: "EMAIL_EXISTS",
            message: "An account with this business email address already exists.",
          },
        ]
      );
    }

    await assertNoDuplicateComplianceIdentifiers(db, { gstin, pan });

    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          display_name: ownerName,
          phone,
        },
      },
    });

    if (error) {
      if (isSupabaseServiceUnavailableError(error)) {
        throw new AppError(AUTH_SERVICE_UNAVAILABLE_MESSAGE, "AUTH_SERVICE_UNAVAILABLE", 503);
      }
      if (/already registered/i.test(error.message)) {
        throw new ConflictError(
          "An account with this business email address already exists.",
          [
            {
              field: "email",
              code: "EMAIL_EXISTS",
              message: "An account with this business email address already exists.",
            },
          ]
        );
      }
      throw new ValidationError(error.message || "Showroom account creation failed.");
    }

    if (!data?.user) {
      throw new AppError("Showroom account could not be created.", "REGISTRATION_FAILED", 500);
    }

    const userId: string = data.user.id;
    const isSubmitted = submitImmediately !== false;
    const verificationStatus = isSubmitted ? "submitted" : "not_submitted";
    const applicationState = isSubmitted ? "submitted" : "draft";
    const slug = generateUniqueShopSlug(shopName);

    let createdShop: { id: string; slug: string; verificationStatus: string; sellingStatus: string };
    try {
      createdShop = await db.$transaction(async (tx) => {
        await assertNoDuplicateComplianceIdentifiers(tx, { gstin, pan });

        await tx.profile.upsert({
          where: { id: userId },
          update: {
            displayName: ownerName,
            phone,
            email: cleanEmail,
            accountStatus: "active",
          },
          create: {
            id: userId,
            displayName: ownerName,
            phone,
            email: cleanEmail,
            accountStatus: "active",
          },
        });

        const existingOwnerShop = await tx.shopMembership.findFirst({
          where: {
            userId,
            status: "active",
            revokedAt: null,
            shop: {
              verificationStatus: { not: "rejected" },
            },
          },
          select: { shopId: true },
        });
        if (existingOwnerShop) {
          throw new ConflictError("This account already holds an active showroom onboarding workspace.");
        }

        const shop = await tx.shop.create({
          data: {
            slug,
            displayName: shopName,
            legalName: legalName ?? null,
            contactEmail: cleanEmail,
            contactPhone: phone,
            locality,
            address: address ?? null,
            verificationStatus,
            sellingStatus: "pending",
          },
        });

        const now = new Date();
        await tx.shopOnboardingApplication.create({
          data: {
            shopId: shop.id,
            applicantUserId: userId,
            currentStep: isSubmitted ? 4 : 2,
            applicationState,
            legalBusinessName: legalName ?? null,
            tradeDisplayName: shopName,
            businessEntityType: businessEntityType ?? null,
            gstin: gstin ?? null,
            pan: pan ?? null,
            bisHallmarkLicense: bisHallmarkLicense ?? null,
            registeredAddressLine1: address ?? null,
            locality,
            city: city ?? "Nagpur",
            state: state ?? "Maharashtra",
            pincode: pincode ?? null,
            contactPersonName: ownerName,
            contactPhone: phone,
            contactEmail: cleanEmail,
            declarationAccepted: isSubmitted,
            declarationAcceptedAt: isSubmitted ? now : null,
            draftSavedAt: now,
            submittedAt: isSubmitted ? now : null,
          },
        });

        await tx.shopMembership.create({
          data: {
            shopId: shop.id,
            userId,
            role: "owner",
            status: "active",
          },
        });

        await tx.shopStatusHistory.create({
          data: {
            shopId: shop.id,
            oldStatus: isSubmitted ? "not_submitted" : null,
            newStatus: verificationStatus,
            reason: isSubmitted
              ? "Showroom onboarding application submitted"
              : "Showroom onboarding draft initialized",
            actorId: userId,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: userId,
            actorRole: "owner",
            action: isSubmitted ? "shop.register" : "shop.onboarding.started",
            entityType: "shop",
            entityId: shop.id,
            shopId: shop.id,
            reason: isSubmitted
              ? "New showroom onboarding application submitted"
              : "New showroom onboarding draft started",
            afterState: {
              displayName: shop.displayName,
              verificationStatus: shop.verificationStatus,
              sellingStatus: shop.sellingStatus,
              gstinMasked: maskComplianceIdentifier(gstin),
              panMasked: maskComplianceIdentifier(pan),
            },
          },
        });

        return shop;
      });
    } catch (txError) {
      // Roll back orphaned Supabase Auth account cleanly when transactional DB write fails
      try {
        const supabaseAdmin = createAdminClient();
        await supabaseAdmin.auth.admin.deleteUser(userId);
      } catch (rollbackError) {
        logger.error("Failed to roll back newly created auth user after onboarding DB failure", rollbackError, {
          userId,
        });
      }
      throw txError;
    }

    const requiresEmailConfirmation = !data.session;
    const redirectTo = requiresEmailConfirmation
      ? isSubmitted
        ? "/seller/login"
        : "/seller/login?returnUrl=%2Fseller%2Fonboarding"
      : isSubmitted
      ? "/seller/dashboard"
      : "/seller/onboarding";

    logger.info("Jeweller onboarding initialized", {
      userId,
      shopId: createdShop.id,
      verificationStatus: createdShop.verificationStatus,
      requiresEmailConfirmation,
    });

    void trackTrustedServerAnalyticsEvent({
      eventName: "seller_registered",
      shopId: createdShop.id,
      userId: data.user.id,
      metadata: { submitImmediately },
    });

    return successResponse({
      shopId: createdShop.id,
      shopSlug: createdShop.slug,
      verificationStatus: createdShop.verificationStatus,
      sellingStatus: createdShop.sellingStatus,
      requiresEmailConfirmation,
      redirectTo,
    });
  } catch (error) {
    const conflict = mapOnboardingPrismaConflict(error);
    if (conflict) {
      return errorResponse(conflict.code, conflict.message, conflict.issues);
    }
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Allows an already signed-in AURIVON user (who does not already own a non-rejected shop)
 * to start a jeweller showroom onboarding draft without creating a duplicate account.
 */
export async function startAuthenticatedOnboardingAction(
  input: unknown
): Promise<ActionResponse<{ shopId: string; shopSlug: string; redirectTo: string }>> {
  try {
    const session = await assertAuthenticatedUser();
    const parsed = startAuthenticatedOnboardingSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Please complete the required showroom onboarding details.",
        mapZodIssuesToFieldIssues(parsed.error)
      );
    }

    const {
      ownerName,
      email,
      phone,
      shopName,
      legalName,
      businessEntityType,
      locality,
      address,
      city,
      state,
      pincode,
      gstin,
      pan,
      bisHallmarkLicense,
      submitImmediately,
    } = parsed.data;

    const cleanEmail = email.toLowerCase().trim();
    const isSubmitted = submitImmediately === true;
    const verificationStatus = isSubmitted ? "submitted" : "not_submitted";
    const applicationState = isSubmitted ? "submitted" : "draft";
    const slug = generateUniqueShopSlug(shopName);

    const createdShop = await db.$transaction(async (tx) => {
      const existingMembership = await tx.shopMembership.findFirst({
        where: {
          userId: session.user.id,
          status: "active",
          revokedAt: null,
          shop: {
            verificationStatus: { not: "rejected" },
          },
        },
        select: { shopId: true },
      });

      if (existingMembership) {
        throw new ConflictError(
          "Your account already has an active showroom workspace. Continue your onboarding from there."
        );
      }

      await assertNoDuplicateComplianceIdentifiers(tx, { gstin, pan });

      const shop = await tx.shop.create({
        data: {
          slug,
          displayName: shopName,
          legalName: legalName ?? null,
          contactEmail: cleanEmail,
          contactPhone: phone,
          locality,
          address: address ?? null,
          verificationStatus,
          sellingStatus: "pending",
        },
      });

      const now = new Date();
      await tx.shopOnboardingApplication.create({
        data: {
          shopId: shop.id,
          applicantUserId: session.user.id,
          currentStep: isSubmitted ? 4 : 2,
          applicationState,
          legalBusinessName: legalName ?? null,
          tradeDisplayName: shopName,
          businessEntityType: businessEntityType ?? null,
          gstin: gstin ?? null,
          pan: pan ?? null,
          bisHallmarkLicense: bisHallmarkLicense ?? null,
          registeredAddressLine1: address ?? null,
          locality,
          city: city ?? "Nagpur",
          state: state ?? "Maharashtra",
          pincode: pincode ?? null,
          contactPersonName: ownerName,
          contactPhone: phone,
          contactEmail: cleanEmail,
          declarationAccepted: isSubmitted,
          declarationAcceptedAt: isSubmitted ? now : null,
          draftSavedAt: now,
          submittedAt: isSubmitted ? now : null,
        },
      });

      await tx.shopMembership.create({
        data: {
          shopId: shop.id,
          userId: session.user.id,
          role: "owner",
          status: "active",
        },
      });

      await tx.shopStatusHistory.create({
        data: {
          shopId: shop.id,
          oldStatus: isSubmitted ? "not_submitted" : null,
          newStatus: verificationStatus,
          reason: isSubmitted
            ? "Showroom onboarding application submitted"
            : "Showroom onboarding draft initialized by signed-in applicant",
          actorId: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "owner",
          action: isSubmitted ? "shop.onboarding.submitted" : "shop.onboarding.started",
          entityType: "shop",
          entityId: shop.id,
          shopId: shop.id,
          reason: "Authenticated applicant initialized showroom onboarding",
          afterState: {
            displayName: shop.displayName,
            verificationStatus: shop.verificationStatus,
            sellingStatus: shop.sellingStatus,
            gstinMasked: maskComplianceIdentifier(gstin),
            panMasked: maskComplianceIdentifier(pan),
          },
        },
      });

      return shop;
    });

    return successResponse({
      shopId: createdShop.id,
      shopSlug: createdShop.slug,
      redirectTo: "/seller/onboarding",
    });
  } catch (error) {
    const conflict = mapOnboardingPrismaConflict(error);
    if (conflict) {
      return errorResponse(conflict.code, conflict.message, conflict.issues);
    }
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Loads the tenant-isolated onboarding application, KYC document vault, status timeline,
 * and configurable KYC policy. Strictly restricted to showroom owners or explicitly
 * delegated KYC staff (`shop.kyc.read`) — ordinary staff members fail closed.
 */
export async function getShopOnboardingWorkspaceAction(
  shopId?: string
): Promise<ActionResponse<ShopOnboardingWorkspaceDTO>> {
  try {
    const authSession = await assertAuthenticatedUser();
    const targetShopId =
      shopId || authSession.shopMemberships.find((m) => m.status === "active")?.shopId;

    if (!targetShopId) {
      throw new ForbiddenError("No active showroom membership found for onboarding workspace.");
    }

    const session = await assertOperationPermission(targetShopId, "shop.kyc.read");

    const ownerFlag = isShopOwner(session, targetShopId);
    let canEditOnboarding = ownerFlag;
    if (!canEditOnboarding) {
      try {
        await assertOperationPermission(targetShopId, "shop.kyc.manage");
        canEditOnboarding = true;
      } catch {
        canEditOnboarding = false;
      }
    }

    const [shop, policy] = await Promise.all([
      db.shop.findUnique({
        where: { id: targetShopId },
        include: {
          onboardingApplication: true,
          kycDocuments: {
            where: { status: "uploaded" },
            orderBy: { createdAt: "desc" },
          },
          statusHistory: {
            orderBy: { createdAt: "desc" },
            take: 20,
          },
        },
      }),
      getKycUploadPolicy(),
    ]);

    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    let appRecord = shop.onboardingApplication;
    if (!appRecord) {
      const derivedState =
        shop.verificationStatus === "not_submitted" ? "draft" : shop.verificationStatus;
      appRecord = await db.shopOnboardingApplication.upsert({
        where: { shopId: shop.id },
        update: {},
        create: {
          shopId: shop.id,
          applicantUserId: session.user.id,
          currentStep: derivedState === "draft" ? 2 : 4,
          applicationState: derivedState,
          legalBusinessName: shop.legalName,
          tradeDisplayName: shop.displayName,
          registeredAddressLine1: shop.address,
          locality: shop.locality,
          contactEmail: shop.contactEmail,
          contactPhone: shop.contactPhone,
          websiteUrl: shop.website,
          businessSummary: shop.description,
          submittedAt: derivedState === "draft" ? null : shop.createdAt,
        },
      });
    }

    const membership = session.shopMemberships.find(
      (m) => m.shopId === targetShopId && m.status === "active"
    );

    return successResponse({
      shop: {
        id: shop.id,
        slug: shop.slug,
        displayName: shop.displayName,
        legalName: shop.legalName,
        verificationStatus: shop.verificationStatus,
        sellingStatus: shop.sellingStatus,
        locality: shop.locality,
        address: shop.address,
        contactEmail: shop.contactEmail,
        contactPhone: shop.contactPhone,
        website: shop.website,
        description: shop.description,
      },
      callerRole: membership?.role ?? "owner",
      canEditOnboarding,
      isEditableStatus: EDITABLE_VERIFICATION_STATUSES.has(shop.verificationStatus),
      application: serializeApplication(appRecord),
      documents: shop.kycDocuments.map(serializeDocument),
      statusHistory: shop.statusHistory.map((h) => ({
        id: h.id,
        oldStatus: h.oldStatus,
        newStatus: h.newStatus,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
      })),
      policy,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Persists multi-step showroom onboarding draft fields directly into PostgreSQL.
 * Enforces owner / `shop.kyc.manage` authority, blocks locked review states,
 * and prevents duplicate active GSTIN/PAN conflicts.
 */
export async function saveShopOnboardingDraftAction(
  shopId: string,
  input: unknown
): Promise<ActionResponse<OnboardingApplicationDTO>> {
  try {
    const session = await assertOperationPermission(shopId, "shop.kyc.manage");
    const parsed = shopOnboardingDraftSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Onboarding draft validation failed. Please review highlighted fields.",
        mapZodIssuesToFieldIssues(parsed.error)
      );
    }

    const existingShop = await db.shop.findUnique({
      where: { id: shopId },
      include: { onboardingApplication: true },
    });

    if (!existingShop) {
      throw new NotFoundError("Showroom");
    }

    if (!EDITABLE_VERIFICATION_STATUSES.has(existingShop.verificationStatus)) {
      throw new AppError(
        `Showroom onboarding cannot be edited while status is '${existingShop.verificationStatus}'.`,
        "INVALID_STATE_TRANSITION",
        409
      );
    }

    const d = parsed.data;
    const nextGstin = d.gstin !== undefined ? d.gstin : existingShop.onboardingApplication?.gstin;
    const nextPan = d.pan !== undefined ? d.pan : existingShop.onboardingApplication?.pan;

    const updatedApp = await db.$transaction(async (tx) => {
      await assertNoDuplicateComplianceIdentifiers(tx, {
        gstin: nextGstin,
        pan: nextPan,
        excludeShopId: shopId,
      });

      const appState =
        existingShop.verificationStatus === "not_submitted"
          ? "draft"
          : existingShop.verificationStatus;

      const shopUpdateData: Record<string, unknown> = {};
      if (d.tradeDisplayName !== undefined) shopUpdateData.displayName = d.tradeDisplayName;
      if (d.legalBusinessName !== undefined) shopUpdateData.legalName = d.legalBusinessName;
      if (d.locality !== undefined) shopUpdateData.locality = d.locality;
      if (d.registeredAddressLine1 !== undefined) shopUpdateData.address = d.registeredAddressLine1;
      if (d.contactEmail !== undefined) shopUpdateData.contactEmail = d.contactEmail;
      if (d.contactPhone !== undefined) shopUpdateData.contactPhone = d.contactPhone;
      if (d.websiteUrl !== undefined) shopUpdateData.website = d.websiteUrl;
      if (d.businessSummary !== undefined) shopUpdateData.description = d.businessSummary;

      if (Object.keys(shopUpdateData).length > 0) {
        await tx.shop.update({
          where: { id: shopId },
          data: shopUpdateData,
        });
      }

      const parsedValidUntil =
        d.bisHallmarkValidUntil === undefined
          ? undefined
          : d.bisHallmarkValidUntil === null
          ? null
          : new Date(`${d.bisHallmarkValidUntil}T00:00:00.000Z`);

      const now = new Date();
      const appRecord = await tx.shopOnboardingApplication.upsert({
        where: { shopId },
        create: {
          shopId,
          applicantUserId: session.user.id,
          currentStep: d.currentStep ?? 2,
          applicationState: appState,
          tradeDisplayName: d.tradeDisplayName ?? existingShop.displayName,
          legalBusinessName: d.legalBusinessName ?? existingShop.legalName,
          businessEntityType: d.businessEntityType ?? null,
          gstin: d.gstin ?? null,
          pan: d.pan ?? null,
          bisHallmarkLicense: d.bisHallmarkLicense ?? null,
          bisHallmarkAuthority: d.bisHallmarkAuthority ?? null,
          bisHallmarkValidUntil: parsedValidUntil ?? null,
          registeredAddressLine1: d.registeredAddressLine1 ?? existingShop.address,
          registeredAddressLine2: d.registeredAddressLine2 ?? null,
          locality: d.locality ?? existingShop.locality,
          city: d.city ?? "Nagpur",
          state: d.state ?? "Maharashtra",
          pincode: d.pincode ?? null,
          contactPersonName: d.contactPersonName ?? null,
          contactPhone: d.contactPhone ?? existingShop.contactPhone,
          contactEmail: d.contactEmail ?? existingShop.contactEmail,
          websiteUrl: d.websiteUrl ?? existingShop.website,
          businessSummary: d.businessSummary ?? existingShop.description,
          onboardingNotes: d.onboardingNotes ?? null,
          declarationAccepted: d.declarationAccepted ?? false,
          declarationAcceptedAt: d.declarationAccepted ? now : null,
          draftSavedAt: now,
        },
        update: {
          ...(d.currentStep !== undefined ? { currentStep: d.currentStep } : {}),
          applicationState: appState,
          ...(d.tradeDisplayName !== undefined ? { tradeDisplayName: d.tradeDisplayName } : {}),
          ...(d.legalBusinessName !== undefined ? { legalBusinessName: d.legalBusinessName } : {}),
          ...(d.businessEntityType !== undefined ? { businessEntityType: d.businessEntityType } : {}),
          ...(d.gstin !== undefined ? { gstin: d.gstin } : {}),
          ...(d.pan !== undefined ? { pan: d.pan } : {}),
          ...(d.bisHallmarkLicense !== undefined ? { bisHallmarkLicense: d.bisHallmarkLicense } : {}),
          ...(d.bisHallmarkAuthority !== undefined ? { bisHallmarkAuthority: d.bisHallmarkAuthority } : {}),
          ...(parsedValidUntil !== undefined ? { bisHallmarkValidUntil: parsedValidUntil } : {}),
          ...(d.registeredAddressLine1 !== undefined
            ? { registeredAddressLine1: d.registeredAddressLine1 }
            : {}),
          ...(d.registeredAddressLine2 !== undefined
            ? { registeredAddressLine2: d.registeredAddressLine2 }
            : {}),
          ...(d.locality !== undefined ? { locality: d.locality } : {}),
          ...(d.city !== undefined ? { city: d.city } : {}),
          ...(d.state !== undefined ? { state: d.state } : {}),
          ...(d.pincode !== undefined ? { pincode: d.pincode } : {}),
          ...(d.contactPersonName !== undefined ? { contactPersonName: d.contactPersonName } : {}),
          ...(d.contactPhone !== undefined ? { contactPhone: d.contactPhone } : {}),
          ...(d.contactEmail !== undefined ? { contactEmail: d.contactEmail } : {}),
          ...(d.websiteUrl !== undefined ? { websiteUrl: d.websiteUrl } : {}),
          ...(d.businessSummary !== undefined ? { businessSummary: d.businessSummary } : {}),
          ...(d.onboardingNotes !== undefined ? { onboardingNotes: d.onboardingNotes } : {}),
          ...(d.declarationAccepted !== undefined
            ? {
                declarationAccepted: d.declarationAccepted,
                declarationAcceptedAt: d.declarationAccepted ? now : null,
              }
            : {}),
          draftSavedAt: now,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: isShopOwner(session, shopId) ? "owner" : "shop_member",
          action: "shop.onboarding.draft_saved",
          entityType: "shop_onboarding_application",
          entityId: appRecord.id,
          shopId,
          reason: "Showroom onboarding details persisted to PostgreSQL",
          afterState: {
            currentStep: appRecord.currentStep,
            applicationState: appRecord.applicationState,
            gstinMasked: maskComplianceIdentifier(appRecord.gstin),
            panMasked: maskComplianceIdentifier(appRecord.pan),
            hasBisHallmarkLicense: Boolean(appRecord.bisHallmarkLicense),
          },
        },
      });

      return appRecord;
    });

    logger.info("Shop onboarding draft saved", {
      shopId,
      userId: session.user.id,
      currentStep: updatedApp.currentStep,
    });

    return successResponse(serializeApplication(updatedApp));
  } catch (error) {
    const conflict = mapOnboardingPrismaConflict(error);
    if (conflict) {
      return errorResponse(conflict.code, conflict.message, conflict.issues);
    }
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Validates and uploads a private KYC document into Supabase Storage (`private-kyc-documents`)
 * and records SHA-256 checksum & metadata in PostgreSQL (`shop_kyc_documents`).
 * Cleans up uploaded object automatically if metadata persistence fails.
 */
export async function uploadShopKycDocumentAction(
  shopId: string,
  formData: FormData
): Promise<ActionResponse<KycDocumentDTO>> {
  let uploadedObjectPath: string | null = null;

  try {
    const session = await assertOperationPermission(shopId, "shop.kyc.manage");

    const shop = await db.shop.findUnique({
      where: { id: shopId },
      include: { onboardingApplication: true },
    });

    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    if (!EDITABLE_VERIFICATION_STATUSES.has(shop.verificationStatus)) {
      throw new AppError(
        `KYC documents cannot be modified while verification status is '${shop.verificationStatus}'.`,
        "INVALID_STATE_TRANSITION",
        409
      );
    }

    const metaParsed = kycDocumentMetadataSchema.safeParse({
      documentType: formData.get("documentType"),
      documentTitle: formData.get("documentTitle"),
      documentReference: formData.get("documentReference"),
      notes: formData.get("notes"),
    });

    if (!metaParsed.success) {
      throw new ValidationError(
        "KYC document metadata validation failed.",
        mapZodIssuesToFieldIssues(metaParsed.error)
      );
    }

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      throw new ValidationError("Please choose a PDF, JPEG, PNG, or WebP document to upload.", [
        { field: "file", code: "FILE_REQUIRED", message: "Please select a document file to upload." },
      ]);
    }

    const policy = await getKycUploadPolicy();
    const existingDocCount = await db.shopKycDocument.count({
      where: { shopId, status: "uploaded" },
    });

    if (existingDocCount >= policy.maxDocumentsPerShop) {
      throw new ValidationError(
        `Maximum limit of ${policy.maxDocumentsPerShop} uploaded KYC documents per showroom reached.`,
        [
          {
            field: "file",
            code: "MAX_DOCUMENTS_REACHED",
            message: `Remove an older document before uploading more than ${policy.maxDocumentsPerShop} files.`,
          },
        ]
      );
    }

    // Fast size guard before allocating full buffer if File.size is clearly excessive
    if (fileEntry.size > policy.maxFileSizeBytes * 1.25) {
      const maxMb = (policy.maxFileSizeBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "");
      throw new ValidationError(`Document exceeds the ${maxMb} MB maximum file size limit.`, [
        { field: "file", code: "FILE_TOO_LARGE", message: `Maximum allowed file size is ${maxMb} MB.` },
      ]);
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const validatedFile = validateKycFileBuffer({
      buffer,
      declaredMimeType: fileEntry.type,
      originalFileName: fileEntry.name,
      policy,
    });

    if (!validatedFile.ok) {
      throw new ValidationError(validatedFile.message, [
        { field: "file", code: validatedFile.code, message: validatedFile.message },
      ]);
    }

    await ensurePrivateKycBucket(policy);

    const objectId = randomUUID();
    const storageObjectPath = `shops/${shopId}/kyc/${objectId}.${validatedFile.data.extension}`;
    const retrievalPath = `/api/kyc/${storageObjectPath}`;

    const supabaseAdmin = createAdminClient();
    const { error: uploadErr } = await supabaseAdmin.storage
      .from(PRIVATE_KYC_BUCKET)
      .upload(storageObjectPath, buffer, {
        contentType: validatedFile.data.mimeType,
        upsert: false,
      });

    if (uploadErr) {
      throw new AppError(
        `Private KYC upload failed: ${uploadErr.message}`,
        "STORAGE_UPLOAD_FAILED",
        500
      );
    }

    uploadedObjectPath = storageObjectPath;

    const createdDoc = await db.$transaction(async (tx) => {
      let appId = shop.onboardingApplication?.id ?? null;
      if (!appId) {
        const createdApp = await tx.shopOnboardingApplication.create({
          data: {
            shopId,
            applicantUserId: session.user.id,
            currentStep: 3,
            applicationState:
              shop.verificationStatus === "not_submitted" ? "draft" : shop.verificationStatus,
            legalBusinessName: shop.legalName,
            tradeDisplayName: shop.displayName,
            locality: shop.locality,
            registeredAddressLine1: shop.address,
            contactEmail: shop.contactEmail,
            contactPhone: shop.contactPhone,
          },
        });
        appId = createdApp.id;
      }

      const doc = await tx.shopKycDocument.create({
        data: {
          shopId,
          applicationId: appId,
          documentType: metaParsed.data.documentType,
          documentTitle: metaParsed.data.documentTitle ?? null,
          documentReference: metaParsed.data.documentReference ?? null,
          storageBucket: PRIVATE_KYC_BUCKET,
          storageObjectPath,
          retrievalPath,
          originalFileName: validatedFile.data.sanitizedFileName,
          mimeType: validatedFile.data.mimeType,
          fileSizeBytes: validatedFile.data.fileSizeBytes,
          sha256Checksum: validatedFile.data.sha256Checksum,
          uploadedBy: session.user.id,
          status: "uploaded",
          notes: metaParsed.data.notes ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: isShopOwner(session, shopId) ? "owner" : "shop_member",
          action: "shop.kyc.document_uploaded",
          entityType: "shop_kyc_document",
          entityId: doc.id,
          shopId,
          reason: `Private KYC document uploaded (${metaParsed.data.documentType})`,
          afterState: {
            documentType: doc.documentType,
            mimeType: doc.mimeType,
            fileSizeBytes: doc.fileSizeBytes,
            sha256Prefix: doc.sha256Checksum.slice(0, 12),
          },
        },
      });

      return doc;
    });

    logger.info("Private KYC document stored securely", {
      shopId,
      userId: session.user.id,
      documentId: createdDoc.id,
      documentType: createdDoc.documentType,
      fileSizeBytes: createdDoc.fileSizeBytes,
    });

    return successResponse(serializeDocument(createdDoc));
  } catch (error) {
    if (uploadedObjectPath) {
      try {
        const supabaseAdmin = createAdminClient();
        await supabaseAdmin.storage.from(PRIVATE_KYC_BUCKET).remove([uploadedObjectPath]);
      } catch (cleanupErr) {
        logger.error("Failed to remove orphan KYC object after DB error", cleanupErr, {
          shopId,
        });
      }
    }

    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Removes/archives an uploaded KYC document while onboarding remains editable.
 */
export async function removeShopKycDocumentAction(
  shopId: string,
  documentId: string
): Promise<ActionResponse<{ documentId: string; status: string }>> {
  try {
    const session = await assertOperationPermission(shopId, "shop.kyc.manage");

    const shop = await db.shop.findUnique({
      where: { id: shopId },
      select: { id: true, verificationStatus: true },
    });

    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    if (!EDITABLE_VERIFICATION_STATUSES.has(shop.verificationStatus)) {
      throw new AppError(
        `KYC documents cannot be removed while verification status is '${shop.verificationStatus}'.`,
        "INVALID_STATE_TRANSITION",
        409
      );
    }

    const doc = await db.shopKycDocument.findFirst({
      where: {
        id: documentId,
        shopId,
        status: "uploaded",
      },
    });

    if (!doc) {
      throw new NotFoundError("KYC document");
    }

    const supabaseAdmin = createAdminClient();
    await supabaseAdmin.storage.from(PRIVATE_KYC_BUCKET).remove([doc.storageObjectPath]);

    await db.$transaction(async (tx) => {
      await tx.shopKycDocument.update({
        where: { id: doc.id },
        data: { status: "archived" },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: isShopOwner(session, shopId) ? "owner" : "shop_member",
          action: "shop.kyc.document_removed",
          entityType: "shop_kyc_document",
          entityId: doc.id,
          shopId,
          reason: `Private KYC document removed by owner (${doc.documentType})`,
          beforeState: {
            documentType: doc.documentType,
            originalFileName: doc.originalFileName,
            status: doc.status,
          },
          afterState: {
            status: "archived",
          },
        },
      });
    });

    return successResponse({ documentId: doc.id, status: "archived" });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Transitions a draft (`not_submitted`) or `rejected` onboarding application into
 * `submitted` while strictly keeping `sellingStatus = 'pending'` (manual verification required).
 */
export async function submitShopOnboardingApplicationAction(
  shopId: string,
  input?: unknown
): Promise<ActionResponse<ShopOnboardingWorkspaceDTO>> {
  try {
    const session = await assertOperationPermission(shopId, "shop.kyc.manage");

    const shop = await db.shop.findUnique({
      where: { id: shopId },
      include: { onboardingApplication: true },
    });

    if (!shop) {
      throw new NotFoundError("Showroom");
    }

    if (!SUBMITTABLE_VERIFICATION_STATUSES.has(shop.verificationStatus)) {
      throw new AppError(
        shop.verificationStatus === "submitted"
          ? "Your showroom onboarding application has already been submitted and is awaiting verification."
          : `Showroom onboarding cannot be submitted from '${shop.verificationStatus}' status.`,
        "INVALID_STATE_TRANSITION",
        409
      );
    }

    let draftInput: Record<string, unknown> = {};
    if (input !== undefined && input !== null) {
      const draftParsed = shopOnboardingDraftSchema.safeParse(input);
      if (!draftParsed.success) {
        throw new ValidationError(
          "Please fix invalid onboarding fields before submitting.",
          mapZodIssuesToFieldIssues(draftParsed.error)
        );
      }
      draftInput = draftParsed.data as Record<string, unknown>;
    }

    const existingApp = shop.onboardingApplication;
    const mergedPayload = {
      tradeDisplayName: draftInput.tradeDisplayName ?? existingApp?.tradeDisplayName ?? shop.displayName,
      legalBusinessName:
        draftInput.legalBusinessName !== undefined
          ? draftInput.legalBusinessName
          : existingApp?.legalBusinessName ?? shop.legalName,
      businessEntityType:
        draftInput.businessEntityType !== undefined
          ? draftInput.businessEntityType
          : existingApp?.businessEntityType ?? null,
      gstin: draftInput.gstin !== undefined ? draftInput.gstin : existingApp?.gstin ?? null,
      pan: draftInput.pan !== undefined ? draftInput.pan : existingApp?.pan ?? null,
      bisHallmarkLicense:
        draftInput.bisHallmarkLicense !== undefined
          ? draftInput.bisHallmarkLicense
          : existingApp?.bisHallmarkLicense ?? null,
      bisHallmarkAuthority:
        draftInput.bisHallmarkAuthority !== undefined
          ? draftInput.bisHallmarkAuthority
          : existingApp?.bisHallmarkAuthority ?? null,
      bisHallmarkValidUntil:
        draftInput.bisHallmarkValidUntil !== undefined
          ? draftInput.bisHallmarkValidUntil
          : existingApp?.bisHallmarkValidUntil
          ? existingApp.bisHallmarkValidUntil.toISOString().slice(0, 10)
          : null,
      registeredAddressLine1:
        draftInput.registeredAddressLine1 !== undefined
          ? draftInput.registeredAddressLine1
          : existingApp?.registeredAddressLine1 ?? shop.address,
      registeredAddressLine2:
        draftInput.registeredAddressLine2 !== undefined
          ? draftInput.registeredAddressLine2
          : existingApp?.registeredAddressLine2 ?? null,
      locality:
        draftInput.locality !== undefined
          ? draftInput.locality
          : existingApp?.locality ?? shop.locality,
      city:
        draftInput.city !== undefined
          ? draftInput.city
          : existingApp?.city ?? "Nagpur",
      state:
        draftInput.state !== undefined
          ? draftInput.state
          : existingApp?.state ?? "Maharashtra",
      pincode:
        draftInput.pincode !== undefined
          ? draftInput.pincode
          : existingApp?.pincode ?? null,
      contactPersonName:
        draftInput.contactPersonName !== undefined
          ? draftInput.contactPersonName
          : existingApp?.contactPersonName ?? session.profile?.displayName ?? null,
      contactPhone:
        draftInput.contactPhone !== undefined
          ? draftInput.contactPhone
          : existingApp?.contactPhone ?? shop.contactPhone,
      contactEmail:
        draftInput.contactEmail !== undefined
          ? draftInput.contactEmail
          : existingApp?.contactEmail ?? shop.contactEmail,
      websiteUrl:
        draftInput.websiteUrl !== undefined
          ? draftInput.websiteUrl
          : existingApp?.websiteUrl ?? shop.website,
      businessSummary:
        draftInput.businessSummary !== undefined
          ? draftInput.businessSummary
          : existingApp?.businessSummary ?? shop.description,
      onboardingNotes:
        draftInput.onboardingNotes !== undefined
          ? draftInput.onboardingNotes
          : existingApp?.onboardingNotes ?? null,
      declarationAccepted:
        draftInput.declarationAccepted !== undefined
          ? draftInput.declarationAccepted
          : existingApp?.declarationAccepted ?? false,
    };

    const submitParsed = shopOnboardingSubmitSchema.safeParse(mergedPayload);
    if (!submitParsed.success) {
      throw new ValidationError(
        "Please complete the required showroom identity, registered address, contact details, and accuracy declaration before submitting.",
        mapZodIssuesToFieldIssues(submitParsed.error)
      );
    }

    const s = submitParsed.data;
    const now = new Date();
    const parsedValidUntil = s.bisHallmarkValidUntil
      ? new Date(`${s.bisHallmarkValidUntil}T00:00:00.000Z`)
      : null;

    await db.$transaction(async (tx) => {
      await assertNoDuplicateComplianceIdentifiers(tx, {
        gstin: s.gstin,
        pan: s.pan,
        excludeShopId: shopId,
      });

      const oldVerificationStatus = shop.verificationStatus;

      await tx.shop.update({
        where: { id: shopId },
        data: {
          displayName: s.tradeDisplayName,
          legalName: s.legalBusinessName ?? null,
          locality: s.locality,
          address: s.registeredAddressLine1,
          contactPhone: s.contactPhone,
          contactEmail: s.contactEmail,
          website: s.websiteUrl ?? null,
          description: s.businessSummary ?? null,
          verificationStatus: "submitted",
          sellingStatus: "pending", // No automatic activation (manual admin review required)
        },
      });

      await tx.shopOnboardingApplication.upsert({
        where: { shopId },
        create: {
          shopId,
          applicantUserId: session.user.id,
          currentStep: 4,
          applicationState: "submitted",
          tradeDisplayName: s.tradeDisplayName,
          legalBusinessName: s.legalBusinessName ?? null,
          businessEntityType: s.businessEntityType ?? null,
          gstin: s.gstin ?? null,
          pan: s.pan ?? null,
          bisHallmarkLicense: s.bisHallmarkLicense ?? null,
          bisHallmarkAuthority: s.bisHallmarkAuthority ?? null,
          bisHallmarkValidUntil: parsedValidUntil,
          registeredAddressLine1: s.registeredAddressLine1,
          registeredAddressLine2: s.registeredAddressLine2 ?? null,
          locality: s.locality,
          city: s.city,
          state: s.state,
          pincode: s.pincode,
          contactPersonName: s.contactPersonName,
          contactPhone: s.contactPhone,
          contactEmail: s.contactEmail,
          websiteUrl: s.websiteUrl ?? null,
          businessSummary: s.businessSummary ?? null,
          onboardingNotes: s.onboardingNotes ?? null,
          declarationAccepted: true,
          declarationAcceptedAt: now,
          draftSavedAt: now,
          submittedAt: now,
        },
        update: {
          currentStep: 4,
          applicationState: "submitted",
          tradeDisplayName: s.tradeDisplayName,
          legalBusinessName: s.legalBusinessName ?? null,
          businessEntityType: s.businessEntityType ?? null,
          gstin: s.gstin ?? null,
          pan: s.pan ?? null,
          bisHallmarkLicense: s.bisHallmarkLicense ?? null,
          bisHallmarkAuthority: s.bisHallmarkAuthority ?? null,
          bisHallmarkValidUntil: parsedValidUntil,
          registeredAddressLine1: s.registeredAddressLine1,
          registeredAddressLine2: s.registeredAddressLine2 ?? null,
          locality: s.locality,
          city: s.city,
          state: s.state,
          pincode: s.pincode,
          contactPersonName: s.contactPersonName,
          contactPhone: s.contactPhone,
          contactEmail: s.contactEmail,
          websiteUrl: s.websiteUrl ?? null,
          businessSummary: s.businessSummary ?? null,
          onboardingNotes: s.onboardingNotes ?? null,
          declarationAccepted: true,
          declarationAcceptedAt: existingApp?.declarationAcceptedAt ?? now,
          draftSavedAt: now,
          submittedAt: now,
        },
      });

      await tx.shopStatusHistory.create({
        data: {
          shopId,
          oldStatus: oldVerificationStatus,
          newStatus: "submitted",
          reason:
            oldVerificationStatus === "rejected"
              ? "Showroom onboarding application re-submitted for verification"
              : "Showroom onboarding application submitted for platform verification",
          actorId: session.user.id,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: isShopOwner(session, shopId) ? "owner" : "shop_member",
          action: "shop.onboarding.submitted",
          entityType: "shop",
          entityId: shopId,
          shopId,
          reason: "Showroom onboarding application formally submitted",
          beforeState: {
            verificationStatus: oldVerificationStatus,
            sellingStatus: shop.sellingStatus,
          },
          afterState: {
            verificationStatus: "submitted",
            sellingStatus: "pending",
            gstinMasked: maskComplianceIdentifier(s.gstin),
            panMasked: maskComplianceIdentifier(s.pan),
            hasBisHallmarkLicense: Boolean(s.bisHallmarkLicense),
          },
        },
      });
    });

    logger.info("Showroom onboarding application submitted", {
      shopId,
      userId: session.user.id,
    });

    return getShopOnboardingWorkspaceAction(shopId);
  } catch (error) {
    const conflict = mapOnboardingPrismaConflict(error);
    if (conflict) {
      return errorResponse(conflict.code, conflict.message, conflict.issues);
    }
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
