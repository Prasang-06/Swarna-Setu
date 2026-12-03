import type { Prisma, PrismaClient } from "@prisma/client";
import type { CatalogueInventoryPolicyConfig } from "./types";

export const CATALOGUE_INVENTORY_POLICY_KEY = "catalogue.inventory_policy";

export const DEFAULT_CATALOGUE_INVENTORY_POLICY: CatalogueInventoryPolicyConfig = {
  lowStockThresholdDefault: 2,
  requireModerationBeforePublish: false,
  requireCategoryForPublish: false,
  requireImageForPublish: false,
  allowPublicDisplayWhenOutOfStock: true,
  autoDeriveAvailabilityFromInventory: true,
  policyStatus: "pending_decision_04_05",
};

type DbReadableClient = Pick<PrismaClient, "platformSetting"> | Pick<Prisma.TransactionClient, "platformSetting">;

export function parseCatalogueInventoryPolicy(raw: unknown): CatalogueInventoryPolicyConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_CATALOGUE_INVENTORY_POLICY };
  }
  const obj = raw as Record<string, unknown>;
  const thresholdRaw = Number(obj.lowStockThresholdDefault);
  return {
    lowStockThresholdDefault:
      Number.isInteger(thresholdRaw) && thresholdRaw >= 0 && thresholdRaw <= 10000
        ? thresholdRaw
        : DEFAULT_CATALOGUE_INVENTORY_POLICY.lowStockThresholdDefault,
    requireModerationBeforePublish:
      typeof obj.requireModerationBeforePublish === "boolean"
        ? obj.requireModerationBeforePublish
        : DEFAULT_CATALOGUE_INVENTORY_POLICY.requireModerationBeforePublish,
    requireCategoryForPublish:
      typeof obj.requireCategoryForPublish === "boolean"
        ? obj.requireCategoryForPublish
        : DEFAULT_CATALOGUE_INVENTORY_POLICY.requireCategoryForPublish,
    requireImageForPublish:
      typeof obj.requireImageForPublish === "boolean"
        ? obj.requireImageForPublish
        : DEFAULT_CATALOGUE_INVENTORY_POLICY.requireImageForPublish,
    allowPublicDisplayWhenOutOfStock:
      typeof obj.allowPublicDisplayWhenOutOfStock === "boolean"
        ? obj.allowPublicDisplayWhenOutOfStock
        : DEFAULT_CATALOGUE_INVENTORY_POLICY.allowPublicDisplayWhenOutOfStock,
    autoDeriveAvailabilityFromInventory:
      typeof obj.autoDeriveAvailabilityFromInventory === "boolean"
        ? obj.autoDeriveAvailabilityFromInventory
        : DEFAULT_CATALOGUE_INVENTORY_POLICY.autoDeriveAvailabilityFromInventory,
    policyStatus:
      typeof obj.policyStatus === "string" && obj.policyStatus.trim()
        ? obj.policyStatus.trim()
        : DEFAULT_CATALOGUE_INVENTORY_POLICY.policyStatus,
  };
}

export async function getCatalogueInventoryPolicy(
  client: DbReadableClient
): Promise<CatalogueInventoryPolicyConfig> {
  try {
    const row = await client.platformSetting.findUnique({
      where: { key: CATALOGUE_INVENTORY_POLICY_KEY },
      select: { value: true },
    });
    return parseCatalogueInventoryPolicy(row?.value);
  } catch {
    return { ...DEFAULT_CATALOGUE_INVENTORY_POLICY };
  }
}

