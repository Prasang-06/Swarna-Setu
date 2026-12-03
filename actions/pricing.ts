"use server";

import "server-only";
import { db } from "@/lib/db";
import { assertAuthenticatedUser, assertOperationPermission } from "@/lib/auth/action-auth";
import { validateAdminAccess } from "@/lib/auth/guards";
import { getServerEnv } from "@/lib/env.server";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { logger } from "@/lib/logger";
import { cmpDec, divDec, absDec, mulDec, subDec, toFixedString, tryParseDecimal, ZERO_DEC } from "@/lib/pricing/decimal";
import {
  getEffectiveBenchmarkRates,
  getEffectiveRateForPurity,
  ingestManualAdminRate,
  listGoldRateHistory,
  resolveRateProviderAdapter,
  syncWithProviderAdapter,
} from "@/lib/pricing/gold-rate-service";
import { getPricingPolicy, updatePricingPolicy } from "@/lib/pricing/policy";
import {
  recalculateProductPriceSnapshot,
  recalculateProductsForRateScope,
  serializeSellerPricingProfile,
} from "@/lib/pricing/recalculation-service";
import {
  canonicalizePurityCode,
  isRateLinkedBullionMetal,
  manualGoldRateInputSchema,
  pricingPolicySchema,
  productPricingProfileInputSchema,
  type GoldRateRecordDTO,
  type PricingPolicyConfig,
  type PreferredRateType,
  type ProductMetalType,
  type PricingMode,
  type MakingChargeType,
  type WastageType,
  type SellerPricingProfileDTO,
} from "@/lib/pricing/types";
import { calculateJewelleryPrice } from "@/lib/pricing/calculator";
import { Prisma } from "@prisma/client";
import type { AppSession } from "@/lib/auth/session";

async function assertAdminSession(): Promise<AppSession> {
  const session = await assertAuthenticatedUser();
  const decision = validateAdminAccess(session);
  if (!decision.allowed) {
    throw new ForbiddenError("Administrative authority is required for this action.");
  }
  return session;
}

async function assertAdminPricingGovernanceAuthority(): Promise<AppSession> {
  const session = await assertAdminSession();
  if (session.platformRoles.includes("super_admin") || session.platformRoles.includes("platform.admin")) {
    return session;
  }

  // Verify explicit DB permission for platform.settings.manage
  const grant = await db.platformRoleAssignment.findFirst({
    where: {
      userId: session.user.id,
      revokedAt: null,
    },
    select: { roleCode: true },
  });

  if (grant) {
    const rolePerm = await db.platformRolePermission.findFirst({
      where: {
        roleCode: { in: session.platformRoles },
        permission: { code: "platform.settings.manage" },
      },
      select: { id: true },
    });
    if (rolePerm) return session;
  }

  throw new ForbiddenError(
    "Managing bullion rates or platform pricing policies requires `platform.settings.manage` / Super Admin authority."
  );
}

export interface PublicGoldRateBoardDTO {
  rates: GoldRateRecordDTO[];
  policySummary: {
    activeProviderCode: string;
    providerLicenseConfirmed: boolean;
    rateSelectionSession: string;
    taxLabel: string;
    taxRatePercent: string;
    taxDisplayMode: "exclusive" | "inclusive";
    cityAdjustmentEnabled: boolean;
    cityName: string;
    staleAfterHours: number;
  };
}

/**
 * Public discovery: Returns current active/fallback benchmark rates and transparent policy metadata.
 */
export async function getPublicCurrentGoldRatesAction(): Promise<ActionResponse<PublicGoldRateBoardDTO>> {
  try {
    const [rates, policy] = await Promise.all([getEffectiveBenchmarkRates(db), getPricingPolicy(db)]);
    return successResponse({
      rates,
      policySummary: {
        activeProviderCode: policy.activeProviderCode,
        providerLicenseConfirmed: policy.providerLicenseConfirmed,
        rateSelectionSession: policy.rateSelectionSession,
        taxLabel: policy.taxRule.taxLabel,
        taxRatePercent: policy.taxRule.taxRatePercent,
        taxDisplayMode: policy.taxRule.displayMode,
        cityAdjustmentEnabled: policy.cityAdjustment.enabled,
        cityName: policy.cityAdjustment.cityName,
        staleAfterHours: policy.staleAfterHours,
      },
    });
  } catch (error) {
    logger.error("Failed to fetch public gold rate board", error);
    return errorResponse("QUERY_FAILED", "Unable to load benchmark bullion rates right now.");
  }
}

export interface SellerProductPricingWorkspaceDTO {
  productId: string;
  shopId: string;
  profile: SellerPricingProfileDTO | null;
  activeRates: GoldRateRecordDTO[];
  policy: PricingPolicyConfig;
}

/**
 * Jeweller Portal: Loads private pricing profile, dynamic reference, and active rates for one product.
 */
export async function getSellerProductPricingAction(
  shopId: string,
  productId: string
): Promise<ActionResponse<SellerProductPricingWorkspaceDTO>> {
  try {
    await assertOperationPermission(shopId, "pricing.read");

    const product = await db.product.findFirst({
      where: { id: productId, shopId },
      include: {
        pricingProfile: true,
        priceSnapshots: {
          where: { isCurrent: true },
          take: 1,
        },
      },
    });

    if (!product) {
      throw new NotFoundError("Product in authorized showroom");
    }

    const [activeRates, policy] = await Promise.all([
      getEffectiveBenchmarkRates(db),
      getPricingPolicy(db),
    ]);

    return successResponse({
      productId: product.id,
      shopId: product.shopId,
      profile: product.pricingProfile
        ? serializeSellerPricingProfile(product.pricingProfile, product.priceSnapshots[0] ?? null)
        : null,
      activeRates,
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
 * Jeweller Portal: Configures dynamic or manual product pricing, validates policy constraints,
 * recalculates snapshot immediately, and preserves calculated estimate alongside manual prices.
 */
export async function upsertProductPricingProfileAction(
  shopId: string,
  productId: string,
  input: unknown
): Promise<ActionResponse<SellerPricingProfileDTO>> {
  try {
    const session = await assertOperationPermission(shopId, "pricing.manage");

    const parsed = productPricingProfileInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Product pricing configuration validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const data = parsed.data;
    const canonicalPurity = canonicalizePurityCode(data.purityCode);

    const policy = await getPricingPolicy(db);

    // Policy checks without hardcoding unapproved business mandates
    if (data.wastageType !== "none") {
      if (!policy.wastagePolicy.enabled || !policy.wastagePolicy.allowedTypes.includes(data.wastageType)) {
        throw new ValidationError(`Wastage mode '${data.wastageType}' is disabled by platform policy.`);
      }
      if (
        data.wastageType === "percentage" &&
        policy.wastagePolicy.maxPercentLimit !== null &&
        Number(data.wastageValue) > policy.wastagePolicy.maxPercentLimit
      ) {
        throw new ValidationError(
          `Wastage percentage cannot exceed platform cap of ${policy.wastagePolicy.maxPercentLimit}%.`
        );
      }
    }

    if (data.pricingMode === "manual_fixed") {
      if (!policy.manualOverridePolicy.allowSellerManualPrice) {
        throw new ValidationError("Seller fixed-price manual overrides are currently disabled by platform policy.");
      }
      if (
        policy.manualOverridePolicy.requireOverrideReason &&
        (!data.manualOverrideReason || data.manualOverrideReason.trim().length < 3)
      ) {
        throw new ValidationError("A brief reason is required when setting a manual fixed selling price.");
      }
    }

    const result = await db.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, shopId },
        include: { pricingProfile: true },
      });

      if (!product) {
        throw new NotFoundError("Product in authorized showroom");
      }

      // Check manual override variance limit if configured in platform policy
      if (
        data.pricingMode === "manual_fixed" &&
        policy.manualOverridePolicy.maxDeltaFromCalculatedPercent !== null &&
        isRateLinkedBullionMetal(data.metalType) &&
        canonicalPurity &&
        data.netMetalWeight
      ) {
        const refRate = await getEffectiveRateForPurity(
          {
            metalType: data.metalType,
            purityCode: canonicalPurity,
            preferredRateType: data.preferredRateType as PreferredRateType,
            policy,
          },
          tx
        );
        if (refRate && data.manualSellingPrice) {
          const refCalc = calculateJewelleryPrice(
            {
              pricingMode: "dynamic_metal",
              metalType: data.metalType as ProductMetalType,
              purityCode: canonicalPurity,
              netMetalWeight: data.netMetalWeight,
              makingChargeType: data.makingChargeType as MakingChargeType,
              makingChargeValue: data.makingChargeValue,
              wastageType: data.wastageType as WastageType,
              wastageValue: data.wastageValue,
              stoneValue: data.stoneValue,
              otherCharges: data.otherCharges,
              localPremiumPerGram: data.localPremiumPerGram,
              currency: policy.defaultCurrency,
            },
            refRate,
            policy
          );
          if (refCalc.calculatedDynamicTotal && cmpDec(refCalc.calculatedDynamicTotal, ZERO_DEC) > 0) {
            const diff = absDec(
              subDec(data.manualSellingPrice, refCalc.calculatedDynamicTotal)
            );
            const pctDiff = mulDec(divDec(diff, refCalc.calculatedDynamicTotal, 6), "100");
            if (cmpDec(pctDiff, String(policy.manualOverridePolicy.maxDeltaFromCalculatedPercent)) > 0) {
              throw new ValidationError(
                `Manual price deviates by more than configured policy tolerance (${policy.manualOverridePolicy.maxDeltaFromCalculatedPercent}%).`
              );
            }
          }
        }
      }

      const isManual = data.pricingMode === "manual_fixed";
      const savedProfile = await tx.productPricingProfile.upsert({
        where: { productId },
        update: {
          pricingMode: data.pricingMode,
          metalType: data.metalType,
          purityCode: canonicalPurity,
          metalFinishNote: data.metalFinishNote?.trim() || null,
          netMetalWeight: data.netMetalWeight ? new Prisma.Decimal(data.netMetalWeight) : null,
          makingChargeType: data.makingChargeType,
          makingChargeValue: new Prisma.Decimal(data.makingChargeValue),
          wastageType: data.wastageType,
          wastageValue: new Prisma.Decimal(data.wastageValue),
          stoneValue: new Prisma.Decimal(data.stoneValue),
          otherCharges: new Prisma.Decimal(data.otherCharges),
          otherChargesLabel: data.otherChargesLabel?.trim() || null,
          manualSellingPrice: isManual && data.manualSellingPrice ? new Prisma.Decimal(data.manualSellingPrice) : null,
          manualOverrideReason: isManual ? data.manualOverrideReason?.trim() || null : null,
          manualSetBy: isManual ? session.user.id : null,
          manualSetAt: isManual ? new Date() : null,
          preferredRateType: data.preferredRateType,
          localPremiumPerGram: new Prisma.Decimal(data.localPremiumPerGram),
          taxProfileCode: data.taxProfileCode?.trim() || null,
          isPricingActive: data.isPricingActive,
          updatedBy: session.user.id,
        },
        create: {
          productId,
          shopId,
          pricingMode: data.pricingMode,
          metalType: data.metalType,
          purityCode: canonicalPurity,
          metalFinishNote: data.metalFinishNote?.trim() || null,
          netMetalWeight: data.netMetalWeight ? new Prisma.Decimal(data.netMetalWeight) : null,
          makingChargeType: data.makingChargeType,
          makingChargeValue: new Prisma.Decimal(data.makingChargeValue),
          wastageType: data.wastageType,
          wastageValue: new Prisma.Decimal(data.wastageValue),
          stoneValue: new Prisma.Decimal(data.stoneValue),
          otherCharges: new Prisma.Decimal(data.otherCharges),
          otherChargesLabel: data.otherChargesLabel?.trim() || null,
          manualSellingPrice: isManual && data.manualSellingPrice ? new Prisma.Decimal(data.manualSellingPrice) : null,
          manualOverrideReason: isManual ? data.manualOverrideReason?.trim() || null : null,
          manualSetBy: isManual ? session.user.id : null,
          manualSetAt: isManual ? new Date() : null,
          preferredRateType: data.preferredRateType,
          localPremiumPerGram: new Prisma.Decimal(data.localPremiumPerGram),
          taxProfileCode: data.taxProfileCode?.trim() || null,
          currency: policy.defaultCurrency || "INR",
          isPricingActive: data.isPricingActive,
          updatedBy: session.user.id,
        },
      });

      const snapshot = await recalculateProductPriceSnapshot(tx, savedProfile, policy);

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "shop_member",
          action: "product.pricing_profile.upsert",
          entityType: "product_pricing_profile",
          entityId: savedProfile.id,
          shopId,
          reason:
            data.pricingMode === "manual_fixed"
              ? data.manualOverrideReason?.trim() || "Configured manual fixed selling price"
              : `Updated pricing configuration (${data.pricingMode})`,
          beforeState: product.pricingProfile
            ? {
                pricingMode: product.pricingProfile.pricingMode,
                metalType: product.pricingProfile.metalType,
                purityCode: product.pricingProfile.purityCode,
                manualSellingPrice: product.pricingProfile.manualSellingPrice?.toString() ?? null,
              }
            : Prisma.JsonNull,
          afterState: {
            pricingMode: savedProfile.pricingMode,
            metalType: savedProfile.metalType,
            purityCode: savedProfile.purityCode,
            netMetalWeight: savedProfile.netMetalWeight?.toString() ?? null,
            manualSellingPrice: savedProfile.manualSellingPrice?.toString() ?? null,
            estimatedTotal: snapshot.estimatedTotal?.toString() ?? null,
            calculatedDynamicTotal: snapshot.calculatedDynamicTotal?.toString() ?? null,
          },
        },
      });

      return serializeSellerPricingProfile(savedProfile, snapshot);
    });

    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Recomputes current price snapshot for an authorized shop product.
 */
export async function recalculateShopProductPriceAction(
  shopId: string,
  productId: string
): Promise<ActionResponse<SellerPricingProfileDTO>> {
  try {
    await assertOperationPermission(shopId, "pricing.manage");

    const dto = await db.$transaction(async (tx) => {
      const profile = await tx.productPricingProfile.findFirst({
        where: { productId, shopId },
      });

      if (!profile) {
        throw new NotFoundError("Product pricing configuration");
      }

      const snapshot = await recalculateProductPriceSnapshot(tx, profile);
      return serializeSellerPricingProfile(profile, snapshot);
    });

    return successResponse(dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export interface AdminGoldRateDashboardDTO {
  activeRates: GoldRateRecordDTO[];
  history: GoldRateRecordDTO[];
  policy: PricingPolicyConfig;
  providerStatus: {
    activeProviderCode: string;
    enabledInEnv: boolean;
    licenseConfirmedInEnv: boolean;
    licenseConfirmedInPolicy: boolean;
    credentialsConfigured: boolean;
    isOperational: boolean;
    notice: string;
  };
  stats: {
    staleSnapshotCount: number;
    rateUnavailableCount: number;
    dynamicProfileCount: number;
    manualFixedProfileCount: number;
    issuedQuotationCount: number;
  };
}

/**
 * Admin Console: Loads rate governance workspace without ever leaking secret values.
 */
export async function getAdminGoldRateDashboardAction(): Promise<
  ActionResponse<AdminGoldRateDashboardDTO>
> {
  try {
    await assertAdminSession();
    const env = getServerEnv();

    const [
      activeRates,
      history,
      policy,
      staleSnapshotCount,
      rateUnavailableCount,
      dynamicProfileCount,
      manualFixedProfileCount,
      issuedQuotationCount,
    ] = await Promise.all([
      getEffectiveBenchmarkRates(db),
      listGoldRateHistory(60, db),
      getPricingPolicy(db),
      db.productPriceSnapshot.count({ where: { isCurrent: true, isStaleRate: true } }),
      db.productPriceSnapshot.count({ where: { isCurrent: true, isRateUnavailable: true } }),
      db.productPricingProfile.count({ where: { pricingMode: "dynamic_metal", isPricingActive: true } }),
      db.productPricingProfile.count({ where: { pricingMode: "manual_fixed", isPricingActive: true } }),
      db.quotation.count(),
    ]);

    const enabledInEnv = env.GOLD_RATE_PROVIDER_ENABLED === "true";
    const licenseConfirmedInEnv = env.GOLD_RATE_PUBLIC_DISPLAY_LICENSE_CONFIRMED === "true";
    const credentialsConfigured = Boolean(
      env.GOLD_RATE_PROVIDER_BASE_URL && env.GOLD_RATE_PROVIDER_API_KEY
    );
    const isOperational =
      policy.activeProviderCode !== "none" &&
      policy.providerLicenseConfirmed &&
      enabledInEnv &&
      licenseConfirmedInEnv &&
      credentialsConfigured;

    const notice = isOperational
      ? `Licensed feed (${policy.activeProviderCode}) is active and authorized.`
      : "Live automated provider sync (including IBJA) is unactivated pending paid API subscription & commercial public display licence confirmation. Admin Manual Fallback Entry is active and clearly labelled across the marketplace.";

    return successResponse({
      activeRates,
      history,
      policy,
      providerStatus: {
        activeProviderCode: policy.activeProviderCode,
        enabledInEnv,
        licenseConfirmedInEnv,
        licenseConfirmedInPolicy: policy.providerLicenseConfirmed,
        credentialsConfigured,
        isOperational,
        notice,
      },
      stats: {
        staleSnapshotCount,
        rateUnavailableCount,
        dynamicProfileCount,
        manualFixedProfileCount,
        issuedQuotationCount,
      },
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
 * Admin Console: Enters a normalized manual fallback bullion rate, recalculates matching
 * dynamic products (while leaving fixed prices and issued quotations untouched), and logs audit.
 */
export async function enterManualGoldRateAction(
  input: unknown
): Promise<ActionResponse<{ rate: GoldRateRecordDTO; recalculatedCount: number }>> {
  try {
    const session = await assertAdminPricingGovernanceAuthority();

    const parsed = manualGoldRateInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Manual gold rate validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const result = await db.$transaction(async (tx) => {
      const { rate, previousRate } = await ingestManualAdminRate(
        parsed.data,
        session.user.id,
        tx
      );

      const { recalculatedCount } = await recalculateProductsForRateScope(tx, {
        metalType: rate.metalType,
        purityCode: rate.purityCode,
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "super_admin",
          action: "gold_rate.manual_fallback.create",
          entityType: "gold_rate_record",
          entityId: rate.id,
          reason: parsed.data.notes,
          beforeState: previousRate
            ? {
                rateId: previousRate.id,
                ratePerGram: previousRate.ratePerGram,
                effectiveDate: previousRate.effectiveDate,
                sourceType: previousRate.sourceType,
              }
            : Prisma.JsonNull,
          afterState: {
            metalType: rate.metalType,
            purityCode: rate.purityCode,
            originalValue: rate.originalValue,
            originalUnit: rate.originalUnit,
            ratePerGram: rate.ratePerGram,
            effectiveDate: rate.effectiveDate,
            isManualFallback: rate.isManualFallback,
            recalculatedProductsCount: recalculatedCount,
          },
        },
      });

      return { rate, recalculatedCount };
    });

    return successResponse(result);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    if (error instanceof Error && error.message.includes("falls outside safety corridor")) {
      return errorResponse("VALIDATION_FAILED", error.message);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Admin Console: Invalidates an erroneous rate record and recalculates active snapshots cleanly.
 */
export async function markGoldRateInvalidAction(
  rateId: string,
  reason: string
): Promise<ActionResponse<{ rateId: string; recalculatedCount: number }>> {
  try {
    const session = await assertAdminPricingGovernanceAuthority();
    if (!reason || reason.trim().length < 3) {
      throw new ValidationError("An audit reason (min 3 characters) is required to invalidate a rate.");
    }

    const res = await db.$transaction(async (tx) => {
      const existing = await tx.goldRateRecord.findUnique({ where: { id: rateId } });
      if (!existing) {
        throw new NotFoundError("Gold rate record");
      }

      await tx.goldRateRecord.update({
        where: { id: rateId },
        data: {
          validationStatus: "invalid",
          rejectionReason: reason.trim(),
        },
      });

      const { recalculatedCount } = await recalculateProductsForRateScope(tx, {
        metalType: existing.metalType,
        purityCode: existing.purityCode,
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "super_admin",
          action: "gold_rate.invalidate",
          entityType: "gold_rate_record",
          entityId: rateId,
          reason: reason.trim(),
          beforeState: {
            validationStatus: existing.validationStatus,
            ratePerGram: existing.ratePerGram.toString(),
          },
          afterState: {
            validationStatus: "invalid",
            recalculatedCount,
          },
        },
      });

      return { rateId, recalculatedCount };
    });

    return successResponse(res);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Admin Console: Triggers licensed provider rate sync (fails closed cleanly when disabled/unlicensed).
 */
export async function syncLiveGoldRatesAction(): Promise<
  ActionResponse<{
    ok: boolean;
    providerCode: string;
    reasonCode?: string;
    message: string;
    syncedCount: number;
    skippedDuplicates: number;
    recalculatedCount: number;
  }>
> {
  try {
    const session = await assertAdminPricingGovernanceAuthority();
    const policy = await getPricingPolicy(db);
    const adapter =
      resolveRateProviderAdapter(
        policy.activeProviderCode === "none" ? "ibja_licensed" : policy.activeProviderCode
      );

    if (!adapter) {
      return successResponse({
        ok: false,
        providerCode: policy.activeProviderCode,
        reasonCode: "PROVIDER_DISABLED",
        message: "No external rate provider is configured. Admin manual fallback remains active.",
        syncedCount: 0,
        skippedDuplicates: 0,
        recalculatedCount: 0,
      });
    }

    const syncResult = await syncWithProviderAdapter(adapter, { actorUserId: session.user.id });

    let recalculatedCount = 0;
    if (syncResult.ok && syncResult.persistedIds.length > 0) {
      const recalc = await recalculateProductsForRateScope(db, {});
      recalculatedCount = recalc.recalculatedCount;

      await db.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "super_admin",
          action: "gold_rate.provider_sync",
          entityType: "platform_setting",
          entityId: "pricing.policy",
          reason: `Synchronized ${syncResult.persistedIds.length} rates via ${syncResult.providerCode}`,
          afterState: {
            providerCode: syncResult.providerCode,
            persistedCount: syncResult.persistedIds.length,
            recalculatedCount,
          },
        },
      });
    }

    return successResponse({
      ok: syncResult.ok,
      providerCode: syncResult.providerCode,
      reasonCode: syncResult.reasonCode,
      message: syncResult.message,
      syncedCount: syncResult.persistedIds.length,
      skippedDuplicates: syncResult.skippedDuplicates,
      recalculatedCount,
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
 * Admin Console: Updates configurable platform pricing & quotation policies safely.
 */
export async function updatePlatformPricingPolicyAction(
  patchInput: unknown,
  reason: string
): Promise<ActionResponse<{ policy: PricingPolicyConfig; recalculatedCount: number }>> {
  try {
    const session = await assertAdminPricingGovernanceAuthority();

    if (!reason || reason.trim().length < 3) {
      throw new ValidationError("An audit reason (min 3 characters) is required when modifying platform pricing policy.");
    }

    const parsed = pricingPolicySchema.partial().safeParse(patchInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Platform pricing policy configuration invalid.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    // Validate numeric tax & city adjustment decimals safely
    if (parsed.data.taxRule?.taxRatePercent) {
      const taxDec = tryParseDecimal(parsed.data.taxRule.taxRatePercent);
      if (!taxDec || cmpDec(taxDec, ZERO_DEC) < 0 || cmpDec(taxDec, "50") > 0) {
        throw new ValidationError("Tax rate percent must be between 0 and 50.");
      }
      parsed.data.taxRule.taxRatePercent = toFixedString(taxDec, 2);
    }
    if (parsed.data.cityAdjustment?.defaultAdjustmentPerGramInr) {
      const adjDec = tryParseDecimal(parsed.data.cityAdjustment.defaultAdjustmentPerGramInr);
      if (!adjDec) {
        throw new ValidationError("City adjustment per gram must be a valid decimal.");
      }
      parsed.data.cityAdjustment.defaultAdjustmentPerGramInr = toFixedString(adjDec, 2);
    }

    const res = await db.$transaction(async (tx) => {
      const { before, after } = await updatePricingPolicy(tx, parsed.data, session.user.id);
      const { recalculatedCount } = await recalculateProductsForRateScope(tx, {});

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "super_admin",
          action: "pricing.policy.update",
          entityType: "platform_setting",
          entityId: "pricing.policy",
          reason: reason.trim(),
          beforeState: before as unknown as Prisma.InputJsonValue,
          afterState: {
            ...(after as unknown as Record<string, unknown>),
            recalculatedCount,
          } as unknown as Prisma.InputJsonValue,
        },
      });

      return { policy: after, recalculatedCount };
    });

    return successResponse(res);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
