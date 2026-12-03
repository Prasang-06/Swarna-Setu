"use server";

import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import {
  assertAnyShopOperationPermission,
  assertAuthenticatedUser,
  assertOperationPermission,
} from "@/lib/auth/action-auth";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { trackTrustedServerAnalyticsEvent } from "@/lib/analytics/events";
import { calculateJewelleryPrice } from "@/lib/pricing/calculator";
import {
  absDec,
  addDec,
  cmpDec,
  divDec,
  mulDec,
  parseDecimal,
  roundHalfUp,
  subDec,
  toFixedString,
  tryParseDecimal,
  ZERO_DEC,
} from "@/lib/pricing/decimal";
import { getEffectiveRateForPurity } from "@/lib/pricing/gold-rate-service";
import { getPricingPolicy } from "@/lib/pricing/policy";
import {
  canonicalizePurityCode,
  isRateLinkedBullionMetal,
  quotationIssueInputSchema,
  type MakingChargeType,
  type PricingPolicyConfig,
  type ProductMetalType,
  type QuotationDTO,
  type QuotationStatus,
  type WastageType,
} from "@/lib/pricing/types";
import {
  assertValidCustomRequestTransition,
  assertValidQuotationTransition,
  resolveQuotationLifecycleState,
} from "@/lib/engagement/state-machine";
import {
  customerQuotationDecisionSchema,
  customerQuotationRevisionRequestSchema,
  withdrawQuotationInputSchema,
} from "@/lib/engagement/schemas";
import {
  dispatchShopEngagementNotifications,
  dispatchUserNotification,
} from "@/lib/notifications/service";
import { Prisma, type Quotation } from "@prisma/client";

type QuotationWithMeta = Quotation & {
  product?: { title: string | null } | null;
  shop?: { displayName: string | null; slug?: string | null } | null;
  enquiry?: { referenceNumber: string | null } | null;
  customRequest?: { referenceNumber: string | null } | null;
  statusHistory?: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    actorRole: string;
    message: string | null;
    createdAt: Date;
    actor?: { displayName: string | null } | null;
  }>;
};

const QUOTATION_DETAIL_INCLUDE = {
  product: { select: { title: true } },
  shop: { select: { displayName: true, slug: true } },
  enquiry: { select: { referenceNumber: true } },
  customRequest: { select: { referenceNumber: true } },
  statusHistory: {
    orderBy: { createdAt: "asc" as const },
    include: { actor: { select: { displayName: true } } },
  },
} as const;

function sanitizeRateSnapshotForCustomer(
  rawSnapshot: unknown,
  pricingMode: string
): Record<string, unknown> {
  const rec = (rawSnapshot as Record<string, unknown>) ?? {};
  if (pricingMode === "manual_fixed") {
    return {
      sourceType: "seller_fixed_quote",
      pricingMode: "manual_fixed",
    };
  }
  const safe: Record<string, unknown> = {
    providerCode: rec.providerCode ?? null,
    sourceType: rec.sourceType ?? null,
    rateType: rec.rateType ?? null,
    baseRatePerGram: rec.baseRatePerGram ?? null,
    applicableRatePerGram: rec.applicableRatePerGram ?? null,
    effectiveDate: rec.effectiveDate ?? null,
    fetchedAt: rec.fetchedAt ?? null,
    isManualFallback: Boolean(rec.isManualFallback),
    isHolidayOrWeekend: Boolean(rec.isHolidayOrWeekend),
    isStale: Boolean(rec.isStale),
    freshnessLabel: rec.freshnessLabel ?? null,
    referenceRatePresent: rec.referenceRatePresent ?? undefined,
    referenceRatePerGram: rec.referenceRatePerGram ?? undefined,
  };
  return safe;
}

function serializeQuotation(
  q: QuotationWithMeta,
  options?: { now?: Date; customerSafe?: boolean }
): QuotationDTO {
  const now = options?.now ?? new Date();
  const customerSafe = options?.customerSafe ?? false;
  const lifecycle = resolveQuotationLifecycleState(q.status, q.validUntil, now);

  const rateSnap = customerSafe
    ? sanitizeRateSnapshotForCustomer(q.rateSnapshotJson, q.pricingMode)
    : ((q.rateSnapshotJson as Record<string, unknown>) ?? {});

  return {
    id: q.id,
    quotationGroupId: q.quotationGroupId,
    quotationNumber: q.quotationNumber,
    versionNumber: q.versionNumber,
    enquiryId: q.enquiryId,
    customRequestId: q.customRequestId ?? null,
    shopId: q.shopId,
    productId: q.productId,
    customerId: q.customerId,
    rateRecordId: q.rateRecordId,
    priceSnapshotId: q.priceSnapshotId,
    status: q.status as QuotationStatus,
    effectiveStatus: lifecycle.effectiveStatus as QuotationStatus,
    isExpired: lifecycle.isExpired,
    pricingMode: q.pricingMode as QuotationDTO["pricingMode"],
    isManualAdjustment: q.isManualAdjustment,
    currency: q.currency,
    rateSnapshot: rateSnap,
    inputsSnapshot: (q.inputsSnapshotJson as Record<string, unknown>) ?? {},
    breakdownSnapshot: (q.breakdownSnapshotJson as Record<string, unknown>) ?? {},
    calculatedPreTax: q.calculatedPreTax.toString(),
    calculatedTax: q.calculatedTax.toString(),
    calculatedTotal: q.calculatedTotal.toString(),
    adjustedPreTax: q.adjustedPreTax ? q.adjustedPreTax.toString() : null,
    adjustedTax: q.adjustedTax ? q.adjustedTax.toString() : null,
    adjustedTotal: q.adjustedTotal.toString(),
    adjustmentDelta: q.adjustmentDelta.toString(),
    adjustmentReason: q.adjustmentReason,
    validityHours: q.validityHours.toString(),
    issuedAt: q.issuedAt.toISOString(),
    validUntil: q.validUntil.toISOString(),
    sellerNotes: q.sellerNotes,
    proposedDesignDetails: q.proposedDesignDetails ?? null,
    acceptedAt: q.acceptedAt ? q.acceptedAt.toISOString() : null,
    declinedAt: q.declinedAt ? q.declinedAt.toISOString() : null,
    withdrawnAt: q.withdrawnAt ? q.withdrawnAt.toISOString() : null,
    revisionRequestedAt: q.revisionRequestedAt
      ? q.revisionRequestedAt.toISOString()
      : null,
    customerResponseMessage: q.customerResponseMessage ?? null,
    version: q.version ?? 1,
    supersededById: q.supersededById,
    createdAt: q.createdAt.toISOString(),
    productTitle: q.product?.title ?? null,
    shopName: q.shop?.displayName ?? null,
    shopSlug: q.shop?.slug ?? null,
    enquiryReferenceNumber: q.enquiry?.referenceNumber ?? null,
    customRequestReferenceNumber: q.customRequest?.referenceNumber ?? null,
    statusHistory: (q.statusHistory ?? []).map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      actorRole: h.actorRole,
      actorName: h.actor?.displayName ?? null,
      message: h.message,
      createdAt: h.createdAt.toISOString(),
    })),
  };
}

function generateQuotationNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = randomUUID().slice(0, 6).toUpperCase();
  return `QT-${datePart}-${rand}`;
}

async function computeQuotationPricingSnapshot(params: {
  tx: Prisma.TransactionClient;
  input: ReturnType<typeof quotationIssueInputSchema.parse>;
  policy: PricingPolicyConfig;
  productManualSellingPrice?: string | null;
}) {
  const { tx, input, policy, productManualSellingPrice } = params;

  const canonicalPurity = canonicalizePurityCode(input.purityCode);
  const requiresBullionRate =
    input.pricingMode === "dynamic_metal" &&
    isRateLinkedBullionMetal(input.metalType);

  let rateDto = null;
  if (isRateLinkedBullionMetal(input.metalType) && canonicalPurity) {
    rateDto = await getEffectiveRateForPurity(
      {
        metalType: input.metalType,
        purityCode: canonicalPurity,
        policy,
      },
      tx
    );
  }

  if (requiresBullionRate && !rateDto) {
    throw new ValidationError(
      `Cannot issue a dynamic bullion quotation: no valid ${input.metalType} rate exists for ${canonicalPurity || "selected purity"}. Switch to Manual/Custom Quote or request Admin fallback rate entry.`
    );
  }

  if (requiresBullionRate && rateDto?.isStale && !input.allowStaleRateOverride) {
    throw new ValidationError(
      `Active benchmark rate is stale (${rateDto.ageHours}h old). Refresh rate or explicitly confirm stale-rate override before issuing this quotation.`
    );
  }

  let calculatedPreTaxStr = "0.00";
  let calculatedTaxStr = "0.00";
  let calculatedTotalStr = "0.00";
  let rateSnapshotJson: Record<string, unknown> = {};
  let breakdownSnapshotJson: Record<string, unknown> = {};

  if (input.pricingMode === "custom_quote") {
    const customCalc = calculateJewelleryPrice(
      {
        pricingMode: "dynamic_metal",
        metalType: "other",
        purityCode: canonicalPurity,
        metalFinishNote: input.metalFinishNote,
        netMetalWeight: input.netMetalWeight ?? null,
        makingChargeType: "flat",
        makingChargeValue: input.makingChargeValue,
        wastageType: "none",
        wastageValue: "0",
        stoneValue: input.stoneValue,
        otherCharges: input.otherCharges,
        otherChargesLabel: input.otherChargesLabel,
        currency: policy.defaultCurrency,
      },
      null,
      policy
    );

    calculatedPreTaxStr = customCalc.preTaxTotal ?? "0.00";
    calculatedTaxStr = customCalc.taxAmount ?? "0.00";
    calculatedTotalStr = customCalc.calculatedDynamicTotal ?? "0.00";
    rateSnapshotJson = {
      sourceType: "custom_quote",
      providerCode: "showroom_custom_quote",
      referenceRatePresent: Boolean(rateDto),
      referenceRatePerGram: rateDto?.ratePerGram ?? null,
    };
    breakdownSnapshotJson = {
      pricingMode: "custom_quote",
      taxLabel: policy.taxRule.taxLabel,
      taxRatePercent: policy.taxRule.taxRatePercent,
      taxDisplayMode: policy.taxRule.displayMode,
      lineItems: customCalc.lineItems,
    };
  } else {
    const manualFallbackPrice =
      productManualSellingPrice || input.manualAdjustedTotal || null;

    if (
      input.pricingMode === "manual_fixed" &&
      (!manualFallbackPrice || Number(manualFallbackPrice) <= 0)
    ) {
      throw new ValidationError(
        "A positive fixed quote price is required for manual fixed quotations."
      );
    }

    const calc = calculateJewelleryPrice(
      {
        pricingMode:
          input.pricingMode === "manual_fixed" ? "manual_fixed" : "dynamic_metal",
        metalType: input.metalType as ProductMetalType,
        purityCode: canonicalPurity,
        metalFinishNote: input.metalFinishNote,
        netMetalWeight: input.netMetalWeight ?? null,
        makingChargeType: input.makingChargeType as MakingChargeType,
        makingChargeValue: input.makingChargeValue,
        wastageType: input.wastageType as WastageType,
        wastageValue: input.wastageValue,
        stoneValue: input.stoneValue,
        otherCharges: input.otherCharges,
        otherChargesLabel: input.otherChargesLabel,
        manualSellingPrice:
          input.pricingMode === "manual_fixed" ? manualFallbackPrice : null,
        localPremiumPerGram: input.localPremiumPerGram,
        currency: policy.defaultCurrency,
      },
      rateDto,
      policy
    );

    if (input.pricingMode === "dynamic_metal" && calc.isRateUnavailable) {
      throw new ValidationError(
        calc.rateUnavailableReason || "Rate unavailable for quotation."
      );
    }

    calculatedPreTaxStr = calc.preTaxTotal ?? "0.00";
    calculatedTaxStr = calc.taxAmount ?? "0.00";
    calculatedTotalStr =
      calc.calculatedDynamicTotal ?? calc.estimatedTotal ?? "0.00";

    rateSnapshotJson = rateDto
      ? {
          rateRecordId: rateDto.id,
          providerCode: rateDto.providerCode,
          sourceType: rateDto.sourceType,
          rateType: rateDto.rateType,
          originalValue: rateDto.originalValue,
          originalUnit: rateDto.originalUnit,
          baseRatePerGram: rateDto.ratePerGram,
          applicableRatePerGram: calc.applicableRatePerGram,
          effectiveDate: rateDto.effectiveDate,
          fetchedAt: rateDto.fetchedAt,
          isManualFallback: rateDto.isManualFallback,
          isHolidayOrWeekend: rateDto.isHolidayOrWeekend,
          isStale: rateDto.isStale,
          staleOverrideConfirmed: input.allowStaleRateOverride,
          freshnessLabel: rateDto.freshnessLabel,
        }
      : { sourceType: "none" };

    breakdownSnapshotJson = {
      pricingMode: input.pricingMode,
      metalValue: calc.metalValue,
      makingCharges: calc.makingCharges,
      makingChargeRuleLabel: calc.makingChargeRuleLabel,
      wastageCharges: calc.wastageCharges,
      wastageRuleLabel: calc.wastageRuleLabel,
      stoneValue: calc.stoneValue,
      otherCharges: calc.otherCharges,
      otherChargesLabel: calc.otherChargesLabel,
      taxLabel: policy.taxRule.taxLabel,
      taxRatePercent: policy.taxRule.taxRatePercent,
      taxDisplayMode: policy.taxRule.displayMode,
      lineItems: calc.lineItems,
    };
  }

  let isManualAdjustment = false;
  let adjustedPreTaxStr: string | null = null;
  let adjustedTaxStr: string | null = null;
  let adjustedTotalStr = calculatedTotalStr;
  let adjustmentDeltaStr = "0.00";

  if (
    input.manualAdjustedTotal !== undefined &&
    input.manualAdjustedTotal !== null &&
    String(input.manualAdjustedTotal).trim() !== ""
  ) {
    const manualTargetDec = tryParseDecimal(input.manualAdjustedTotal);
    if (!manualTargetDec || cmpDec(manualTargetDec, ZERO_DEC) <= 0) {
      throw new ValidationError("Adjusted quotation total must be greater than zero.");
    }
    const roundedTargetStr = toFixedString(roundHalfUp(manualTargetDec, 2), 2);
    const deltaDec = roundHalfUp(subDec(roundedTargetStr, calculatedTotalStr), 2);

    if (cmpDec(deltaDec, ZERO_DEC) !== 0) {
      if (!policy.quotationPolicy.allowManualAdjustment) {
        throw new ValidationError(
          "Manual quotation adjustments are disabled by platform policy."
        );
      }
      if (
        policy.quotationPolicy.requireAdjustmentReason &&
        (!input.adjustmentReason || input.adjustmentReason.trim().length < 3)
      ) {
        throw new ValidationError(
          "An explicit adjustment reason is required whenever overriding the calculated quotation amount."
        );
      }

      if (cmpDec(calculatedTotalStr, ZERO_DEC) > 0) {
        const pctDelta = mulDec(divDec(absDec(deltaDec), calculatedTotalStr, 6), "100");
        if (
          cmpDec(deltaDec, ZERO_DEC) < 0 &&
          policy.quotationPolicy.maxNegativeDeltaPercent !== null &&
          cmpDec(pctDelta, String(policy.quotationPolicy.maxNegativeDeltaPercent)) > 0
        ) {
          throw new ValidationError(
            `Downward quotation adjustment exceeds policy ceiling (${policy.quotationPolicy.maxNegativeDeltaPercent}%).`
          );
        }
        if (
          cmpDec(deltaDec, ZERO_DEC) > 0 &&
          policy.quotationPolicy.maxPositiveDeltaPercent !== null &&
          cmpDec(pctDelta, String(policy.quotationPolicy.maxPositiveDeltaPercent)) > 0
        ) {
          throw new ValidationError(
            `Upward quotation adjustment exceeds policy ceiling (${policy.quotationPolicy.maxPositiveDeltaPercent}%).`
          );
        }
      }

      isManualAdjustment = true;
      adjustedTotalStr = roundedTargetStr;
      adjustmentDeltaStr = toFixedString(deltaDec, 2);

      const taxRate = parseDecimal(policy.taxRule.taxRatePercent || "3.00");
      const onePlusRate = addDec("1", divDec(taxRate, "100", 6));
      const adjPreDec = roundHalfUp(divDec(roundedTargetStr, onePlusRate, 6), 2);
      const adjTaxDec = roundHalfUp(subDec(roundedTargetStr, adjPreDec), 2);
      adjustedPreTaxStr = toFixedString(adjPreDec, 2);
      adjustedTaxStr = toFixedString(adjTaxDec, 2);
    }
  }

  const inputsSnapshotJson = {
    metalType: input.metalType,
    purityCode: canonicalPurity,
    metalFinishNote: input.metalFinishNote?.trim() || null,
    netMetalWeight: input.netMetalWeight ?? null,
    makingChargeType: input.makingChargeType,
    makingChargeValue: input.makingChargeValue,
    wastageType: input.wastageType,
    wastageValue: input.wastageValue,
    stoneValue: input.stoneValue,
    otherCharges: input.otherCharges,
    otherChargesLabel: input.otherChargesLabel?.trim() || null,
    localPremiumPerGram: input.localPremiumPerGram,
    cityAdjustmentEnabled: policy.cityAdjustment.enabled,
    cityAdjustmentPerGram: policy.cityAdjustment.enabled
      ? policy.cityAdjustment.defaultAdjustmentPerGramInr
      : "0.00",
    taxRatePercent: policy.taxRule.taxRatePercent,
    taxDisplayMode: policy.taxRule.displayMode,
  };

  return {
    rateDto,
    rateSnapshotJson,
    inputsSnapshotJson,
    breakdownSnapshotJson,
    calculatedPreTaxStr,
    calculatedTaxStr,
    calculatedTotalStr,
    isManualAdjustment,
    adjustedPreTaxStr,
    adjustedTaxStr,
    adjustedTotalStr,
    adjustmentDeltaStr,
  };
}

async function createImmutableQuotationVersion(params: {
  tx: Prisma.TransactionClient;
  shopId: string;
  actorId: string;
  input: ReturnType<typeof quotationIssueInputSchema.parse>;
  proposedDesignDetails?: string | null;
  policy: PricingPolicyConfig;
  explicitPreviousQuotationId?: string;
}): Promise<{
  dto: QuotationDTO;
  notifyCustomerId: string | null;
  enquiryReferenceNumber: string;
  shopDisplayName: string;
  isRevision: boolean;
}> {
  const {
    tx,
    shopId,
    actorId,
    input,
    proposedDesignDetails,
    policy,
    explicitPreviousQuotationId,
  } = params;

  const enquiry = await tx.enquiry.findFirst({
    where: { id: input.enquiryId, shopId },
    include: {
      product: {
        include: {
          pricingProfile: { select: { manualSellingPrice: true } },
          priceSnapshots: { where: { isCurrent: true }, take: 1 },
        },
      },
      customRequest: { select: { id: true, status: true, referenceNumber: true } },
      shop: { select: { displayName: true, slug: true } },
    },
  });

  if (!enquiry) {
    throw new NotFoundError("Customer enquiry in authorized showroom");
  }

  if (enquiry.status === "closed") {
    throw new ValidationError("Cannot issue a quotation on a closed enquiry.");
  }

  const existingVersions = await tx.quotation.findMany({
    where: { enquiryId: enquiry.id, shopId },
    orderBy: { versionNumber: "desc" },
  });

  if (explicitPreviousQuotationId) {
    const foundTarget = existingVersions.find(
      (v) => v.id === explicitPreviousQuotationId
    );
    if (!foundTarget) {
      throw new NotFoundError("Previous quotation version in authorized showroom");
    }
    if (foundTarget.status === "accepted") {
      throw new ValidationError(
        "An accepted quotation cannot be revised in-place or superseded."
      );
    }
  }

  const latestExisting = existingVersions[0] ?? null;
  const quotationGroupId = latestExisting?.quotationGroupId ?? randomUUID();
  const quotationNumber =
    latestExisting?.quotationNumber ?? generateQuotationNumber();
  const nextVersionNumber = latestExisting
    ? latestExisting.versionNumber + 1
    : 1;

  const validityHours = Math.min(
    policy.quotationPolicy.maxValidityHours,
    Math.max(1, input.validityHours ?? policy.quotationPolicy.defaultValidityHours)
  );

  const issuedAt = new Date();
  const validUntil = new Date(issuedAt.getTime() + validityHours * 3600_000);

  const computed = await computeQuotationPricingSnapshot({
    tx,
    input,
    policy,
    productManualSellingPrice:
      enquiry.product?.pricingProfile?.manualSellingPrice?.toString() ?? null,
  });

  const created = await tx.quotation.create({
    data: {
      quotationGroupId,
      quotationNumber,
      versionNumber: nextVersionNumber,
      enquiryId: enquiry.id,
      customRequestId: enquiry.customRequestId ?? null,
      shopId,
      productId: enquiry.productId,
      customerId: enquiry.customerId,
      rateRecordId: computed.rateDto?.id ?? null,
      priceSnapshotId: enquiry.product?.priceSnapshots[0]?.id ?? null,
      status: "issued",
      pricingMode: input.pricingMode,
      isManualAdjustment: computed.isManualAdjustment,
      currency: policy.defaultCurrency || "INR",
      rateSnapshotJson: computed.rateSnapshotJson as Prisma.InputJsonValue,
      inputsSnapshotJson: computed.inputsSnapshotJson as Prisma.InputJsonValue,
      breakdownSnapshotJson: computed.breakdownSnapshotJson as Prisma.InputJsonValue,
      calculatedPreTax: new Prisma.Decimal(computed.calculatedPreTaxStr),
      calculatedTax: new Prisma.Decimal(computed.calculatedTaxStr),
      calculatedTotal: new Prisma.Decimal(computed.calculatedTotalStr),
      adjustedPreTax: computed.adjustedPreTaxStr
        ? new Prisma.Decimal(computed.adjustedPreTaxStr)
        : null,
      adjustedTax: computed.adjustedTaxStr
        ? new Prisma.Decimal(computed.adjustedTaxStr)
        : null,
      adjustedTotal: new Prisma.Decimal(computed.adjustedTotalStr),
      adjustmentDelta: new Prisma.Decimal(computed.adjustmentDeltaStr),
      adjustmentReason: input.adjustmentReason?.trim() || null,
      validityHours: new Prisma.Decimal(validityHours.toFixed(2)),
      issuedAt,
      validUntil,
      sellerNotes: input.sellerNotes?.trim() || null,
      proposedDesignDetails: proposedDesignDetails?.trim() || null,
      createdBy: actorId,
      updatedBy: actorId,
      version: 1,
    },
    include: QUOTATION_DETAIL_INCLUDE,
  });

  // Mark prior non-terminal active versions ('issued', 'revision_requested', 'draft') as superseded
  const activePriorVersions = existingVersions.filter(
    (v) =>
      v.status === "issued" ||
      v.status === "revision_requested" ||
      v.status === "draft"
  );

  for (const prior of activePriorVersions) {
    await tx.quotation.updateMany({
      where: { id: prior.id, version: prior.version },
      data: {
        status: "superseded",
        supersededById: created.id,
        updatedBy: actorId,
        version: { increment: 1 },
      },
    });
    await tx.quotationStatusHistory.create({
      data: {
        quotationId: prior.id,
        fromStatus: prior.status,
        toStatus: "superseded",
        actorId,
        actorRole: "shop_member",
        message: `Superseded by ${quotationNumber} v${nextVersionNumber}`,
      },
    });
  }

  await tx.quotationStatusHistory.create({
    data: {
      quotationId: created.id,
      fromStatus: null,
      toStatus: "issued",
      actorId,
      actorRole: "shop_member",
      message:
        nextVersionNumber > 1
          ? input.adjustmentReason?.trim() ||
            `Revised quotation v${nextVersionNumber} issued`
          : `Issued formal quotation ${quotationNumber} v${nextVersionNumber}`,
    },
  });

  const prevMeta = (enquiry.metadata as Record<string, unknown>) ?? {};
  await tx.enquiry.update({
    where: { id: enquiry.id },
    data: {
      status: "quoted",
      lastRespondedAt: issuedAt,
      version: { increment: 1 },
      metadata: {
        ...prevMeta,
        latestQuotationId: created.id,
        latestQuotationNumber: `${created.quotationNumber} v${created.versionNumber}`,
        latestQuotedTotal: computed.adjustedTotalStr,
        sellerResponse:
          input.sellerNotes?.trim() ||
          (typeof prevMeta.sellerResponse === "string"
            ? prevMeta.sellerResponse
            : `Formal quotation ${created.quotationNumber} v${created.versionNumber} issued.`),
        respondedAt: issuedAt.toISOString(),
        respondedBy: actorId,
      } as Prisma.InputJsonValue,
    },
  });

  if (enquiry.status !== "quoted") {
    await tx.enquiryStatusHistory.create({
      data: {
        entityType: "enquiry",
        enquiryId: enquiry.id,
        fromStatus: enquiry.status,
        toStatus: "quoted",
        actorId,
        actorRole: "shop_member",
        reason: `Quotation ${quotationNumber} v${nextVersionNumber} issued`,
      },
    });
  }

  if (enquiry.customRequest) {
    const cr = enquiry.customRequest;
    if (
      cr.status === "submitted" ||
      cr.status === "under_review" ||
      cr.status === "revision_requested" ||
      cr.status === "quotation_sent"
    ) {
      assertValidCustomRequestTransition(cr.status, "quotation_sent");
      await tx.customJewelleryRequest.update({
        where: { id: cr.id },
        data: { status: "quotation_sent", version: { increment: 1 } },
      });
      if (cr.status !== "quotation_sent") {
        await tx.enquiryStatusHistory.create({
          data: {
            entityType: "custom_request",
            customRequestId: cr.id,
            fromStatus: cr.status,
            toStatus: "quotation_sent",
            actorId,
            actorRole: "shop_member",
            reason: `Showroom ${enquiry.shop.displayName} sent quotation ${quotationNumber} v${nextVersionNumber}`,
          },
        });
      }
    }
  }

  const isRevision = nextVersionNumber > 1;
  await tx.auditLog.create({
    data: {
      actorId,
      actorRole: "shop_member",
      action: isRevision ? "quotation.revise" : "quotation.issue",
      entityType: "quotation",
      entityId: created.id,
      shopId,
      reason:
        input.adjustmentReason?.trim() ||
        `Issued immutable quotation ${quotationNumber} v${nextVersionNumber}`,
      afterState: {
        quotationNumber,
        versionNumber: nextVersionNumber,
        enquiryId: enquiry.id,
        customRequestId: enquiry.customRequestId ?? null,
        rateRecordId: computed.rateDto?.id ?? null,
        calculatedTotal: computed.calculatedTotalStr,
        adjustedTotal: computed.adjustedTotalStr,
        isManualAdjustment: computed.isManualAdjustment,
        validUntil: validUntil.toISOString(),
      },
    },
  });

  const reloaded = await tx.quotation.findUniqueOrThrow({
    where: { id: created.id },
    include: QUOTATION_DETAIL_INCLUDE,
  });

  return {
    dto: serializeQuotation(reloaded, { now: issuedAt }),
    notifyCustomerId: enquiry.customerId,
    enquiryReferenceNumber: enquiry.referenceNumber,
    shopDisplayName: enquiry.shop.displayName,
    isRevision,
  };
}

/**
 * Jeweller Portal: Saves or updates a mutable seller-only draft quotation prior to issuance.
 * Draft quotations remain strictly invisible to customers until explicitly issued.
 */
export async function saveDraftQuotationAction(
  shopId: string,
  rawInput: unknown
): Promise<ActionResponse<QuotationDTO>> {
  try {
    const session = await assertOperationPermission(shopId, "quotations.manage");

    const parsed = quotationIssueInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Draft quotation input validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const extraObj =
      typeof rawInput === "object" && rawInput !== null
        ? (rawInput as Record<string, unknown>)
        : {};
    const existingDraftId =
      typeof extraObj.quotationId === "string" && extraObj.quotationId.trim()
        ? extraObj.quotationId.trim()
        : null;
    const proposedDesignDetails =
      typeof extraObj.proposedDesignDetails === "string"
        ? extraObj.proposedDesignDetails.trim().slice(0, 2000)
        : null;

    const dto = await db.$transaction(async (tx) => {
      const policy = await getPricingPolicy(tx);
      const enquiry = await tx.enquiry.findFirst({
        where: { id: parsed.data.enquiryId, shopId },
        include: {
          product: {
            include: {
              pricingProfile: { select: { manualSellingPrice: true } },
              priceSnapshots: { where: { isCurrent: true }, take: 1 },
            },
          },
        },
      });
      if (!enquiry) {
        throw new NotFoundError("Customer enquiry in authorized showroom");
      }

      const computed = await computeQuotationPricingSnapshot({
        tx,
        input: parsed.data,
        policy,
        productManualSellingPrice:
          enquiry.product?.pricingProfile?.manualSellingPrice?.toString() ?? null,
      });

      const validityHours = Math.min(
        policy.quotationPolicy.maxValidityHours,
        Math.max(
          1,
          parsed.data.validityHours ?? policy.quotationPolicy.defaultValidityHours
        )
      );
      const now = new Date();
      const validUntil = new Date(now.getTime() + validityHours * 3600_000);

      if (existingDraftId) {
        const existingDraft = await tx.quotation.findFirst({
          where: { id: existingDraftId, shopId, enquiryId: enquiry.id },
        });
        if (!existingDraft) {
          throw new NotFoundError("Draft quotation");
        }
        if (existingDraft.status !== "draft") {
          throw new ValidationError(
            "Issued quotations are immutable and cannot be edited in place."
          );
        }

        const updatedDraft = await tx.quotation.update({
          where: { id: existingDraft.id },
          data: {
            rateRecordId: computed.rateDto?.id ?? null,
            pricingMode: parsed.data.pricingMode,
            isManualAdjustment: computed.isManualAdjustment,
            currency: policy.defaultCurrency || "INR",
            rateSnapshotJson: computed.rateSnapshotJson as Prisma.InputJsonValue,
            inputsSnapshotJson: computed.inputsSnapshotJson as Prisma.InputJsonValue,
            breakdownSnapshotJson:
              computed.breakdownSnapshotJson as Prisma.InputJsonValue,
            calculatedPreTax: new Prisma.Decimal(computed.calculatedPreTaxStr),
            calculatedTax: new Prisma.Decimal(computed.calculatedTaxStr),
            calculatedTotal: new Prisma.Decimal(computed.calculatedTotalStr),
            adjustedPreTax: computed.adjustedPreTaxStr
              ? new Prisma.Decimal(computed.adjustedPreTaxStr)
              : null,
            adjustedTax: computed.adjustedTaxStr
              ? new Prisma.Decimal(computed.adjustedTaxStr)
              : null,
            adjustedTotal: new Prisma.Decimal(computed.adjustedTotalStr),
            adjustmentDelta: new Prisma.Decimal(computed.adjustmentDeltaStr),
            adjustmentReason: parsed.data.adjustmentReason?.trim() || null,
            validityHours: new Prisma.Decimal(validityHours.toFixed(2)),
            validUntil,
            sellerNotes: parsed.data.sellerNotes?.trim() || null,
            proposedDesignDetails,
            updatedBy: session.user.id,
            version: { increment: 1 },
          },
          include: QUOTATION_DETAIL_INCLUDE,
        });

        return serializeQuotation(updatedDraft, { now });
      }

      const existingVersions = await tx.quotation.findMany({
        where: { enquiryId: enquiry.id, shopId },
        orderBy: { versionNumber: "desc" },
        select: { quotationGroupId: true, quotationNumber: true, versionNumber: true },
      });
      const latest = existingVersions[0] ?? null;

      const createdDraft = await tx.quotation.create({
        data: {
          quotationGroupId: latest?.quotationGroupId ?? randomUUID(),
          quotationNumber: latest?.quotationNumber ?? generateQuotationNumber(),
          versionNumber: latest ? latest.versionNumber + 1 : 1,
          enquiryId: enquiry.id,
          customRequestId: enquiry.customRequestId ?? null,
          shopId,
          productId: enquiry.productId,
          customerId: enquiry.customerId,
          rateRecordId: computed.rateDto?.id ?? null,
          priceSnapshotId: enquiry.product?.priceSnapshots[0]?.id ?? null,
          status: "draft",
          pricingMode: parsed.data.pricingMode,
          isManualAdjustment: computed.isManualAdjustment,
          currency: policy.defaultCurrency || "INR",
          rateSnapshotJson: computed.rateSnapshotJson as Prisma.InputJsonValue,
          inputsSnapshotJson: computed.inputsSnapshotJson as Prisma.InputJsonValue,
          breakdownSnapshotJson:
            computed.breakdownSnapshotJson as Prisma.InputJsonValue,
          calculatedPreTax: new Prisma.Decimal(computed.calculatedPreTaxStr),
          calculatedTax: new Prisma.Decimal(computed.calculatedTaxStr),
          calculatedTotal: new Prisma.Decimal(computed.calculatedTotalStr),
          adjustedPreTax: computed.adjustedPreTaxStr
            ? new Prisma.Decimal(computed.adjustedPreTaxStr)
            : null,
          adjustedTax: computed.adjustedTaxStr
            ? new Prisma.Decimal(computed.adjustedTaxStr)
            : null,
          adjustedTotal: new Prisma.Decimal(computed.adjustedTotalStr),
          adjustmentDelta: new Prisma.Decimal(computed.adjustmentDeltaStr),
          adjustmentReason: parsed.data.adjustmentReason?.trim() || null,
          validityHours: new Prisma.Decimal(validityHours.toFixed(2)),
          issuedAt: now,
          validUntil,
          sellerNotes: parsed.data.sellerNotes?.trim() || null,
          proposedDesignDetails,
          createdBy: session.user.id,
          updatedBy: session.user.id,
          version: 1,
        },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      await tx.quotationStatusHistory.create({
        data: {
          quotationId: createdDraft.id,
          fromStatus: null,
          toStatus: "draft",
          actorId: session.user.id,
          actorRole: "shop_member",
          message: "Saved internal quotation draft",
        },
      });

      const reloaded = await tx.quotation.findUniqueOrThrow({
        where: { id: createdDraft.id },
        include: QUOTATION_DETAIL_INCLUDE,
      });
      return serializeQuotation(reloaded, { now });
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

/**
 * Jeweller Portal: Promotes an existing draft quotation to an immutable 'issued' snapshot.
 */
export async function issueDraftQuotationAction(
  shopId: string,
  draftQuotationId: string
): Promise<ActionResponse<QuotationDTO>> {
  try {
    const session = await assertOperationPermission(shopId, "quotations.manage");
    const now = new Date();

    const outcome = await db.$transaction(async (tx) => {
      const draft = await tx.quotation.findFirst({
        where: { id: draftQuotationId, shopId },
        include: {
          enquiry: {
            include: {
              shop: { select: { displayName: true } },
              customRequest: { select: { id: true, status: true } },
            },
          },
        },
      });
      if (!draft) {
        throw new NotFoundError("Draft quotation in authorized showroom");
      }
      assertValidQuotationTransition(draft.status, "issued");
      if (draft.status !== "draft") {
        throw new ValidationError("Only draft quotations can be issued via this action.");
      }

      const validityHrs = Number(draft.validityHours.toString()) || 24;
      const validUntil = new Date(now.getTime() + validityHrs * 3600_000);

      const updateRes = await tx.quotation.updateMany({
        where: { id: draft.id, shopId, status: "draft", version: draft.version },
        data: {
          status: "issued",
          issuedAt: now,
          validUntil,
          updatedBy: session.user.id,
          version: { increment: 1 },
        },
      });
      if (updateRes.count !== 1) {
        throw new ValidationError("Concurrent update prevented issuing draft quotation.");
      }

      const priors = await tx.quotation.findMany({
        where: {
          enquiryId: draft.enquiryId,
          shopId,
          id: { not: draft.id },
          status: { in: ["issued", "revision_requested"] },
        },
      });
      for (const prior of priors) {
        await tx.quotation.updateMany({
          where: { id: prior.id, version: prior.version },
          data: {
            status: "superseded",
            supersededById: draft.id,
            updatedBy: session.user.id,
            version: { increment: 1 },
          },
        });
        await tx.quotationStatusHistory.create({
          data: {
            quotationId: prior.id,
            fromStatus: prior.status,
            toStatus: "superseded",
            actorId: session.user.id,
            actorRole: "shop_member",
            message: `Superseded by ${draft.quotationNumber} v${draft.versionNumber}`,
          },
        });
      }

      await tx.quotationStatusHistory.create({
        data: {
          quotationId: draft.id,
          fromStatus: "draft",
          toStatus: "issued",
          actorId: session.user.id,
          actorRole: "shop_member",
          message: `Published quotation ${draft.quotationNumber} v${draft.versionNumber}`,
        },
      });

      const prevMeta = (draft.enquiry.metadata as Record<string, unknown>) ?? {};
      await tx.enquiry.update({
        where: { id: draft.enquiryId },
        data: {
          status: "quoted",
          lastRespondedAt: now,
          version: { increment: 1 },
          metadata: {
            ...prevMeta,
            latestQuotationId: draft.id,
            latestQuotationNumber: `${draft.quotationNumber} v${draft.versionNumber}`,
            latestQuotedTotal: draft.adjustedTotal.toString(),
          } as Prisma.InputJsonValue,
        },
      });

      if (draft.enquiry.customRequest) {
        const cr = draft.enquiry.customRequest;
        if (
          cr.status === "submitted" ||
          cr.status === "under_review" ||
          cr.status === "revision_requested"
        ) {
          await tx.customJewelleryRequest.update({
            where: { id: cr.id },
            data: { status: "quotation_sent", version: { increment: 1 } },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "shop_member",
          action: draft.versionNumber > 1 ? "quotation.revise" : "quotation.issue",
          entityType: "quotation",
          entityId: draft.id,
          shopId,
          reason: `Issued draft quotation ${draft.quotationNumber} v${draft.versionNumber}`,
        },
      });

      const reloaded = await tx.quotation.findUniqueOrThrow({
        where: { id: draft.id },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      return {
        dto: serializeQuotation(reloaded, { now }),
        customerId: draft.enquiry.customerId,
        shopName: draft.enquiry.shop.displayName,
        isRevision: draft.versionNumber > 1,
      };
    });

    if (outcome.customerId) {
      await dispatchUserNotification({
        recipientUserId: outcome.customerId,
        recipientShopId: shopId,
        eventType: outcome.isRevision ? "quotation_revised" : "quotation_issued",
        entityType: "quotation",
        entityId: outcome.dto.id,
        title: outcome.isRevision
          ? `Revised Quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}`
          : `New Quotation ${outcome.dto.quotationNumber}`,
        safePreview: `${outcome.shopName} sent ${
          outcome.isRevision ? "a revised quotation" : "a showroom quotation"
        } (${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}) on AURIVON. Sign in to review terms.`,
        targetPath: `/customer/bookings?quotation=${outcome.dto.id}`,
        idempotencyBaseKey: `${outcome.isRevision ? "quotation_revised" : "quotation_issued"}:${outcome.dto.id}`,
      });
    }

    void trackTrustedServerAnalyticsEvent({
      eventName: "quotation_issued",
      shopId,
      productId: outcome.dto.productId ?? null,
      userId: outcome.customerId ?? null,
      metadata: { version: outcome.dto.versionNumber },
    });

    return successResponse(outcome.dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Issues a new immutable quotation snapshot linked to a showroom enquiry.
 */
export async function issueQuotationAction(
  shopId: string,
  rawInput: unknown
): Promise<ActionResponse<QuotationDTO>> {
  try {
    const session = await assertOperationPermission(shopId, "quotations.manage");

    const parsed = quotationIssueInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Quotation input validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const extraObj =
      typeof rawInput === "object" && rawInput !== null
        ? (rawInput as Record<string, unknown>)
        : {};
    const proposedDesignDetails =
      typeof extraObj.proposedDesignDetails === "string"
        ? extraObj.proposedDesignDetails.trim().slice(0, 2000)
        : null;

    const outcome = await db.$transaction(async (tx) => {
      const policy = await getPricingPolicy(tx);
      return createImmutableQuotationVersion({
        tx,
        shopId,
        actorId: session.user.id,
        input: parsed.data,
        proposedDesignDetails,
        policy,
      });
    });

    if (outcome.notifyCustomerId) {
      await dispatchUserNotification({
        recipientUserId: outcome.notifyCustomerId,
        recipientShopId: shopId,
        eventType: outcome.isRevision ? "quotation_revised" : "quotation_issued",
        entityType: "quotation",
        entityId: outcome.dto.id,
        title: outcome.isRevision
          ? `Revised Quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}`
          : `New Quotation ${outcome.dto.quotationNumber}`,
        safePreview: `${outcome.shopDisplayName} shared ${
          outcome.isRevision ? "an updated quotation" : "a showroom quotation"
        } (${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}) for ${outcome.enquiryReferenceNumber}. Sign in to review.`,
        targetPath: `/customer/bookings?quotation=${outcome.dto.id}`,
        idempotencyBaseKey: `${outcome.isRevision ? "quotation_revised" : "quotation_issued"}:${outcome.dto.id}`,
      });
    }

    void trackTrustedServerAnalyticsEvent({
      eventName: "quotation_issued",
      shopId,
      productId: outcome.dto.productId ?? null,
      userId: outcome.notifyCustomerId ?? null,
      metadata: { version: outcome.dto.versionNumber },
    });

    return successResponse(outcome.dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Creates a revised quotation version (v + 1) and marks prior version superseded.
 */
export async function reviseQuotationAction(
  shopId: string,
  previousQuotationId: string,
  rawInput: unknown
): Promise<ActionResponse<QuotationDTO>> {
  try {
    const session = await assertOperationPermission(shopId, "quotations.manage");

    const parsed = quotationIssueInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Revised quotation input validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const extraObj =
      typeof rawInput === "object" && rawInput !== null
        ? (rawInput as Record<string, unknown>)
        : {};
    const proposedDesignDetails =
      typeof extraObj.proposedDesignDetails === "string"
        ? extraObj.proposedDesignDetails.trim().slice(0, 2000)
        : null;

    const outcome = await db.$transaction(async (tx) => {
      const policy = await getPricingPolicy(tx);
      return createImmutableQuotationVersion({
        tx,
        shopId,
        actorId: session.user.id,
        input: parsed.data,
        proposedDesignDetails,
        policy,
        explicitPreviousQuotationId: previousQuotationId,
      });
    });

    if (outcome.notifyCustomerId) {
      await dispatchUserNotification({
        recipientUserId: outcome.notifyCustomerId,
        recipientShopId: shopId,
        eventType: "quotation_revised",
        entityType: "quotation",
        entityId: outcome.dto.id,
        title: `Revised Quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}`,
        safePreview: `${outcome.shopDisplayName} issued revised quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}. Sign in to compare changes and respond.`,
        targetPath: `/customer/bookings?quotation=${outcome.dto.id}`,
        idempotencyBaseKey: `quotation_revised:${outcome.dto.id}`,
      });
    }

    return successResponse(outcome.dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Withdraws an active draft/issued/revision_requested quotation safely with OCC.
 */
export async function withdrawQuotationAction(
  shopId: string,
  rawInput: unknown
): Promise<ActionResponse<QuotationDTO>> {
  try {
    const session = await assertOperationPermission(shopId, "quotations.manage");
    const parsed = withdrawQuotationInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Quotation withdrawal validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const now = new Date();
    const outcome = await db.$transaction(async (tx) => {
      const existing = await tx.quotation.findFirst({
        where: { id: parsed.data.quotationId, shopId },
        include: {
          enquiry: { select: { customerId: true, referenceNumber: true } },
          shop: { select: { displayName: true } },
        },
      });
      if (!existing) {
        throw new NotFoundError("Quotation in authorized showroom");
      }

      if (
        parsed.data.expectedVersion !== undefined &&
        existing.version !== parsed.data.expectedVersion
      ) {
        throw new ValidationError(
          "Quotation status changed concurrently before withdrawal could complete."
        );
      }

      assertValidQuotationTransition(existing.status, "withdrawn");

      const res = await tx.quotation.updateMany({
        where: {
          id: existing.id,
          shopId,
          status: existing.status,
          version: existing.version,
        },
        data: {
          status: "withdrawn",
          withdrawnAt: now,
          updatedBy: session.user.id,
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        throw new ValidationError(
          "Concurrent customer response or team update prevented withdrawing this quotation."
        );
      }

      await tx.quotationStatusHistory.create({
        data: {
          quotationId: existing.id,
          fromStatus: existing.status,
          toStatus: "withdrawn",
          actorId: session.user.id,
          actorRole: "shop_member",
          message: parsed.data.reason || "Quotation withdrawn by showroom",
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "shop_member",
          action: "quotation.withdraw",
          entityType: "quotation",
          entityId: existing.id,
          shopId,
          reason:
            parsed.data.reason ||
            `Showroom withdrew quotation ${existing.quotationNumber} v${existing.versionNumber}`,
          beforeState: { status: existing.status },
          afterState: { status: "withdrawn" },
        },
      });

      const reloaded = await tx.quotation.findUniqueOrThrow({
        where: { id: existing.id },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      return {
        dto: serializeQuotation(reloaded, { now }),
        wasDraft: existing.status === "draft",
        customerId: existing.customerId ?? existing.enquiry.customerId,
        shopName: existing.shop.displayName,
      };
    });

    if (!outcome.wasDraft && outcome.customerId) {
      await dispatchUserNotification({
        recipientUserId: outcome.customerId,
        recipientShopId: shopId,
        eventType: "quotation_withdrawn",
        entityType: "quotation",
        entityId: outcome.dto.id,
        title: `Quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber} Withdrawn`,
        safePreview: `${outcome.shopName} withdrew quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}. Sign in for updated enquiry status.`,
        targetPath: `/customer/bookings?quotation=${outcome.dto.id}`,
        idempotencyBaseKey: `quotation_withdrawn:${outcome.dto.id}`,
      });
    }

    return successResponse(outcome.dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Jeweller Portal: Lists quotation versions scoped strictly to the authorized showroom.
 */
export async function listShopQuotationsAction(
  shopId: string,
  enquiryId?: string
): Promise<ActionResponse<QuotationDTO[]>> {
  try {
    await assertAnyShopOperationPermission(shopId, [
      "quotations.read",
      "quotations.manage",
    ]);

    const rows = await db.quotation.findMany({
      where: {
        shopId,
        ...(enquiryId ? { enquiryId } : {}),
      },
      orderBy: [{ issuedAt: "desc" }, { versionNumber: "desc" }],
      include: QUOTATION_DETAIL_INCLUDE,
    });

    const now = new Date();
    return successResponse(rows.map((r) => serializeQuotation(r, { now })));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Customer Portal: Lists non-draft quotation versions belonging strictly to the authenticated customer.
 * Draft quotations created inside a showroom are strictly excluded.
 */
export async function listCustomerQuotationsAction(
  enquiryId?: string
): Promise<ActionResponse<QuotationDTO[]>> {
  try {
    const session = await assertAuthenticatedUser();

    const rows = await db.quotation.findMany({
      where: {
        status: { not: "draft" },
        ...(enquiryId ? { enquiryId } : {}),
        OR: [
          { customerId: session.user.id },
          { enquiry: { customerId: session.user.id } },
        ],
      },
      orderBy: [{ issuedAt: "desc" }, { versionNumber: "desc" }],
      include: QUOTATION_DETAIL_INCLUDE,
    });

    const now = new Date();
    return successResponse(
      rows.map((r) => serializeQuotation(r, { now, customerSafe: true }))
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Customer Portal: Accepts an active, non-expired quotation issued to the current customer.
 * STRICT INVARIANT: Acceptance records customer agreement only and NEVER auto-creates orders or payments.
 */
export async function acceptCustomerQuotationAction(
  quotationId: string,
  message?: string | null,
  expectedVersion?: number
): Promise<ActionResponse<QuotationDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const parsedMsg = customerQuotationDecisionSchema.safeParse({
      quotationId,
      message: message ?? null,
      expectedVersion,
    });
    if (!parsedMsg.success) {
      throw new ValidationError("Invalid quotation acceptance input.");
    }

    const now = new Date();

    const outcome = await db.$transaction(async (tx) => {
      const existing = await tx.quotation.findFirst({
        where: {
          id: quotationId,
          status: { not: "draft" },
          OR: [
            { customerId: session.user.id },
            { enquiry: { customerId: session.user.id } },
          ],
        },
        include: {
          shop: { select: { displayName: true } },
          enquiry: { select: { id: true, referenceNumber: true } },
          customRequest: { select: { id: true, status: true } },
        },
      });

      if (!existing) {
        throw new ForbiddenError("Quotation not found for your customer account.");
      }

      if (
        parsedMsg.data.expectedVersion !== undefined &&
        existing.version !== parsedMsg.data.expectedVersion
      ) {
        throw new ValidationError(
          "This quotation was updated concurrently. Please refresh and try again."
        );
      }

      if (existing.status !== "issued") {
        throw new ValidationError(
          `Quotation cannot be accepted in status '${existing.status}'.`
        );
      }

      if (now.getTime() > existing.validUntil.getTime()) {
        throw new ValidationError(
          "This quotation has expired. Please request a revised quotation from the showroom."
        );
      }

      assertValidQuotationTransition(existing.status, "accepted");

      const updateRes = await tx.quotation.updateMany({
        where: {
          id: existing.id,
          status: "issued",
          version: existing.version,
        },
        data: {
          status: "accepted",
          acceptedAt: now,
          customerResponseMessage: parsedMsg.data.message ?? null,
          updatedBy: session.user.id,
          version: { increment: 1 },
        },
      });

      if (updateRes.count !== 1) {
        throw new ValidationError(
          "Concurrent update detected while accepting quotation. Please refresh."
        );
      }

      await tx.quotationStatusHistory.create({
        data: {
          quotationId: existing.id,
          fromStatus: existing.status,
          toStatus: "accepted",
          actorId: session.user.id,
          actorRole: "customer",
          message:
            parsedMsg.data.message ||
            "Customer accepted formal showroom quotation.",
        },
      });

      if (existing.customRequest && existing.customRequest.status !== "accepted") {
        assertValidCustomRequestTransition(
          existing.customRequest.status,
          "accepted"
        );
        await tx.customJewelleryRequest.update({
          where: { id: existing.customRequest.id },
          data: { status: "accepted", version: { increment: 1 } },
        });
        await tx.enquiryStatusHistory.create({
          data: {
            entityType: "custom_request",
            customRequestId: existing.customRequest.id,
            fromStatus: existing.customRequest.status,
            toStatus: "accepted",
            actorId: session.user.id,
            actorRole: "customer",
            reason: `Accepted quotation ${existing.quotationNumber} v${existing.versionNumber}`,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "customer",
          action: "quotation.accept",
          entityType: "quotation",
          entityId: existing.id,
          shopId: existing.shopId,
          reason: `Customer accepted quotation ${existing.quotationNumber} v${existing.versionNumber}`,
          afterState: {
            status: "accepted",
            adjustedTotal: existing.adjustedTotal.toString(),
          },
        },
      });

      const reloaded = await tx.quotation.findUniqueOrThrow({
        where: { id: existing.id },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      return {
        dto: serializeQuotation(reloaded, { now, customerSafe: true }),
        shopId: existing.shopId,
        enquiryRef: existing.enquiry.referenceNumber,
      };
    });

    await dispatchShopEngagementNotifications({
      shopId: outcome.shopId,
      eventType: "quotation_accepted",
      entityType: "quotation",
      entityId: outcome.dto.id,
      title: `Quotation Accepted: ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}`,
      safePreview: `Customer accepted quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber} (${outcome.enquiryRef}) on AURIVON. Sign in to view details.`,
      targetPath: "/seller/dashboard?section=enquiries",
      idempotencyBaseKey: `quotation_accepted:${outcome.dto.id}`,
    });

    void trackTrustedServerAnalyticsEvent({
      eventName: "quotation_accepted",
      shopId: outcome.shopId,
      productId: outcome.dto.productId ?? null,
      userId: session.user.id,
      metadata: { version: outcome.dto.versionNumber },
    });

    return successResponse(outcome.dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Customer Portal: Declines an issued quotation with an optional response message.
 */
export async function declineCustomerQuotationAction(
  rawInput: unknown
): Promise<ActionResponse<QuotationDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const parsed = customerQuotationDecisionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Quotation decline validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const now = new Date();
    const outcome = await db.$transaction(async (tx) => {
      const existing = await tx.quotation.findFirst({
        where: {
          id: parsed.data.quotationId,
          status: { not: "draft" },
          OR: [
            { customerId: session.user.id },
            { enquiry: { customerId: session.user.id } },
          ],
        },
        include: {
          enquiry: { select: { referenceNumber: true } },
          customRequest: { select: { id: true, status: true } },
        },
      });

      if (!existing) {
        throw new ForbiddenError("Quotation not found for your customer account.");
      }

      if (
        parsed.data.expectedVersion !== undefined &&
        existing.version !== parsed.data.expectedVersion
      ) {
        throw new ValidationError(
          "This quotation was updated concurrently. Please refresh and try again."
        );
      }

      assertValidQuotationTransition(existing.status, "declined");

      const updateRes = await tx.quotation.updateMany({
        where: {
          id: existing.id,
          status: existing.status,
          version: existing.version,
        },
        data: {
          status: "declined",
          declinedAt: now,
          customerResponseMessage: parsed.data.message ?? null,
          updatedBy: session.user.id,
          version: { increment: 1 },
        },
      });

      if (updateRes.count !== 1) {
        throw new ValidationError("Concurrent update prevented declining quotation.");
      }

      await tx.quotationStatusHistory.create({
        data: {
          quotationId: existing.id,
          fromStatus: existing.status,
          toStatus: "declined",
          actorId: session.user.id,
          actorRole: "customer",
          message: parsed.data.message || "Declined by customer",
        },
      });

      if (existing.customRequest && existing.customRequest.status === "quotation_sent") {
        const otherActive = await tx.quotation.count({
          where: {
            customRequestId: existing.customRequest.id,
            id: { not: existing.id },
            status: { in: ["issued", "accepted", "revision_requested"] },
          },
        });
        if (otherActive === 0) {
          assertValidCustomRequestTransition(
            existing.customRequest.status,
            "declined"
          );
          await tx.customJewelleryRequest.update({
            where: { id: existing.customRequest.id },
            data: { status: "declined", version: { increment: 1 } },
          });
          await tx.enquiryStatusHistory.create({
            data: {
              entityType: "custom_request",
              customRequestId: existing.customRequest.id,
              fromStatus: existing.customRequest.status,
              toStatus: "declined",
              actorId: session.user.id,
              actorRole: "customer",
              reason: `Customer declined quotation ${existing.quotationNumber} v${existing.versionNumber}`,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "customer",
          action: "quotation.decline",
          entityType: "quotation",
          entityId: existing.id,
          shopId: existing.shopId,
          reason: `Customer declined quotation ${existing.quotationNumber} v${existing.versionNumber}`,
        },
      });

      const reloaded = await tx.quotation.findUniqueOrThrow({
        where: { id: existing.id },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      return {
        dto: serializeQuotation(reloaded, { now, customerSafe: true }),
        shopId: existing.shopId,
        enquiryRef: existing.enquiry.referenceNumber,
      };
    });

    await dispatchShopEngagementNotifications({
      shopId: outcome.shopId,
      eventType: "quotation_declined",
      entityType: "quotation",
      entityId: outcome.dto.id,
      title: `Quotation Declined: ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}`,
      safePreview: `Customer declined quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber} (${outcome.enquiryRef}) on AURIVON.`,
      targetPath: "/seller/dashboard?section=enquiries",
      idempotencyBaseKey: `quotation_declined:${outcome.dto.id}`,
    });

    return successResponse(outcome.dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Customer Portal: Requests a formal revision on an active issued quotation with feedback.
 */
export async function requestQuotationRevisionAction(
  rawInput: unknown
): Promise<ActionResponse<QuotationDTO>> {
  try {
    const session = await assertAuthenticatedUser();
    const parsed = customerQuotationRevisionRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        "Revision request validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const now = new Date();
    const outcome = await db.$transaction(async (tx) => {
      const existing = await tx.quotation.findFirst({
        where: {
          id: parsed.data.quotationId,
          status: { not: "draft" },
          OR: [
            { customerId: session.user.id },
            { enquiry: { customerId: session.user.id } },
          ],
        },
        include: {
          enquiry: { select: { id: true, status: true, referenceNumber: true } },
          customRequest: { select: { id: true, status: true } },
        },
      });

      if (!existing) {
        throw new ForbiddenError("Quotation not found for your customer account.");
      }

      if (
        parsed.data.expectedVersion !== undefined &&
        existing.version !== parsed.data.expectedVersion
      ) {
        throw new ValidationError(
          "This quotation was updated concurrently. Please refresh and try again."
        );
      }

      assertValidQuotationTransition(existing.status, "revision_requested");

      const updateRes = await tx.quotation.updateMany({
        where: {
          id: existing.id,
          status: "issued",
          version: existing.version,
        },
        data: {
          status: "revision_requested",
          revisionRequestedAt: now,
          customerResponseMessage: parsed.data.message,
          updatedBy: session.user.id,
          version: { increment: 1 },
        },
      });

      if (updateRes.count !== 1) {
        throw new ValidationError(
          "Concurrent update prevented requesting a quotation revision."
        );
      }

      await tx.quotationStatusHistory.create({
        data: {
          quotationId: existing.id,
          fromStatus: existing.status,
          toStatus: "revision_requested",
          actorId: session.user.id,
          actorRole: "customer",
          message: parsed.data.message,
        },
      });

      if (existing.enquiry.status === "quoted") {
        await tx.enquiry.update({
          where: { id: existing.enquiryId },
          data: { status: "in_review", version: { increment: 1 } },
        });
        await tx.enquiryStatusHistory.create({
          data: {
            entityType: "enquiry",
            enquiryId: existing.enquiryId,
            fromStatus: existing.enquiry.status,
            toStatus: "in_review",
            actorId: session.user.id,
            actorRole: "customer",
            reason: "Customer requested quotation revision",
          },
        });
      }

      if (
        existing.customRequest &&
        existing.customRequest.status === "quotation_sent"
      ) {
        assertValidCustomRequestTransition(
          existing.customRequest.status,
          "revision_requested"
        );
        await tx.customJewelleryRequest.update({
          where: { id: existing.customRequest.id },
          data: { status: "revision_requested", version: { increment: 1 } },
        });
        await tx.enquiryStatusHistory.create({
          data: {
            entityType: "custom_request",
            customRequestId: existing.customRequest.id,
            fromStatus: existing.customRequest.status,
            toStatus: "revision_requested",
            actorId: session.user.id,
            actorRole: "customer",
            reason: `Customer requested revision on ${existing.quotationNumber} v${existing.versionNumber}`,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: "customer",
          action: "quotation.revision_request",
          entityType: "quotation",
          entityId: existing.id,
          shopId: existing.shopId,
          reason: `Customer requested revision on ${existing.quotationNumber} v${existing.versionNumber}`,
        },
      });

      const reloaded = await tx.quotation.findUniqueOrThrow({
        where: { id: existing.id },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      return {
        dto: serializeQuotation(reloaded, { now, customerSafe: true }),
        shopId: existing.shopId,
        enquiryRef: existing.enquiry.referenceNumber,
      };
    });

    await dispatchShopEngagementNotifications({
      shopId: outcome.shopId,
      eventType: "quotation_revision_requested",
      entityType: "quotation",
      entityId: outcome.dto.id,
      title: `Revision Requested: ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber}`,
      safePreview: `Customer requested a revision to quotation ${outcome.dto.quotationNumber} v${outcome.dto.versionNumber} (${outcome.enquiryRef}) on AURIVON. Sign in to review notes.`,
      targetPath: "/seller/dashboard?section=enquiries",
      idempotencyBaseKey: `quotation_revision_requested:${outcome.dto.id}`,
    });

    return successResponse(outcome.dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

export async function getQuotationVersionHistoryAction(
  quotationGroupId: string
): Promise<ActionResponse<QuotationDTO[]>> {
  try {
    const session = await assertAuthenticatedUser();
    const first = await db.quotation.findFirst({
      where: { quotationGroupId },
      select: { shopId: true, customerId: true, enquiry: { select: { customerId: true } } },
    });
    if (!first) {
      throw new NotFoundError("Quotation group");
    }

    const isOwnerCustomer =
      first.customerId === session.user.id ||
      first.enquiry.customerId === session.user.id;

    let customerSafe = true;
    if (!isOwnerCustomer) {
      await assertAnyShopOperationPermission(first.shopId, [
        "quotations.read",
        "quotations.manage",
      ]);
      customerSafe = false;
    }

    const rows = await db.quotation.findMany({
      where: {
        quotationGroupId,
        ...(customerSafe ? { status: { not: "draft" } } : {}),
      },
      orderBy: { versionNumber: "asc" },
      include: QUOTATION_DETAIL_INCLUDE,
    });

    const now = new Date();
    return successResponse(rows.map((r) => serializeQuotation(r, { now, customerSafe })));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}
