import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import {
  DEFAULT_PRICING_POLICY,
  pricingPolicySchema,
  type PricingPolicyConfig,
} from "./types";

export const PRICING_POLICY_KEY = "pricing.policy";

type PrismaClientLike = typeof db | Prisma.TransactionClient;

/**
 * Loads the configurable platform pricing policy from `platform_settings['pricing.policy']`,
 * safely merging defaults without inventing unauthorized business rules.
 */
export async function getPricingPolicy(
  client: PrismaClientLike = db
): Promise<PricingPolicyConfig> {
  try {
    const row = await client.platformSetting.findUnique({
      where: { key: PRICING_POLICY_KEY },
      select: { value: true },
    });

    if (!row || !row.value || typeof row.value !== "object") {
      return DEFAULT_PRICING_POLICY;
    }

    const parsed = pricingPolicySchema.safeParse(row.value);
    if (!parsed.success) {
      return DEFAULT_PRICING_POLICY;
    }

    return parsed.data;
  } catch {
    return DEFAULT_PRICING_POLICY;
  }
}

export async function updatePricingPolicy(
  client: PrismaClientLike,
  patch: Partial<PricingPolicyConfig>,
  updatedByUserId: string
): Promise<{ before: PricingPolicyConfig; after: PricingPolicyConfig }> {
  const current = await getPricingPolicy(client);
  const merged = pricingPolicySchema.parse({
    ...current,
    ...patch,
    cityAdjustment: {
      ...current.cityAdjustment,
      ...(patch.cityAdjustment ?? {}),
    },
    taxRule: {
      ...current.taxRule,
      ...(patch.taxRule ?? {}),
    },
    wastagePolicy: {
      ...current.wastagePolicy,
      ...(patch.wastagePolicy ?? {}),
    },
    quotationPolicy: {
      ...current.quotationPolicy,
      ...(patch.quotationPolicy ?? {}),
    },
    manualOverridePolicy: {
      ...current.manualOverridePolicy,
      ...(patch.manualOverridePolicy ?? {}),
    },
  });

  await client.platformSetting.upsert({
    where: { key: PRICING_POLICY_KEY },
    update: {
      value: merged as unknown as Prisma.InputJsonValue,
      updatedBy: updatedByUserId,
    },
    create: {
      key: PRICING_POLICY_KEY,
      value: merged as unknown as Prisma.InputJsonValue,
      description:
        "Configurable pricing engine, benchmark provider, tax, wastage, manual override, and quotation policies",
      isSecret: false,
      updatedBy: updatedByUserId,
    },
  });

  return { before: current, after: merged };
}

