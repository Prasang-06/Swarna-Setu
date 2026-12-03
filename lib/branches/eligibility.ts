import { ValidationError } from "@/lib/errors/app-error";
import type { ShopBranchEligibilitySummary } from "./types";

export const MIN_ACTIVE_BRANCHES_FOR_ACTIVATION = 1;

export interface BranchEligibilityCandidate {
  status: string;
  isPrimary: boolean;
}

/**
 * Pure domain evaluator determining whether a showroom satisfies the physical
 * branch prerequisite for marketplace activation (`sellingStatus = 'active'`).
 */
export function evaluateBranchActivationEligibility(
  branches: BranchEligibilityCandidate[]
): ShopBranchEligibilitySummary {
  const totalBranchCount = branches.length;
  const activeBranches = branches.filter((b) => b.status === "active");
  const activeBranchCount = activeBranches.length;
  const inactiveBranchCount = totalBranchCount - activeBranchCount;
  const hasPrimaryActiveBranch = activeBranches.some((b) => b.isPrimary);
  const eligible = activeBranchCount >= MIN_ACTIVE_BRANCHES_FOR_ACTIVATION;

  return {
    eligible,
    activeBranchCount,
    inactiveBranchCount,
    totalBranchCount,
    hasPrimaryActiveBranch,
    reason: eligible
      ? null
      : "At least one active physical showroom branch is required before verifying or activating this showroom.",
  };
}

/**
 * Queries current PostgreSQL branch state (using either `db` or a Prisma `$transaction` client)
 * and evaluates showroom activation eligibility.
 */
export async function checkShopActivationEligibility(
  client: {
    shopBranch: {
      findMany: (args: {
        where: { shopId: string };
        select: { status: true; isPrimary: true };
      }) => Promise<BranchEligibilityCandidate[]>;
    };
  },
  shopId: string
): Promise<ShopBranchEligibilitySummary> {
  const branches = await client.shopBranch.findMany({
    where: { shopId },
    select: { status: true, isPrimary: true },
  });

  return evaluateBranchActivationEligibility(branches);
}

/**
 * Enforces the shop-activation branch eligibility invariant inside verification workflows.
 */
export async function assertShopActivationBranchEligibility(
  client: {
    shopBranch: {
      findMany: (args: {
        where: { shopId: string };
        select: { status: true; isPrimary: true };
      }) => Promise<BranchEligibilityCandidate[]>;
    };
  },
  shopId: string
): Promise<ShopBranchEligibilitySummary> {
  const summary = await checkShopActivationEligibility(client, shopId);

  if (!summary.eligible) {
    throw new ValidationError(
      summary.reason ??
        "At least one active physical showroom branch is required before activating the showroom.",
      [
        {
          field: "branches",
          code: "ACTIVE_BRANCH_REQUIRED",
          message:
            summary.reason ??
            "Configure at least one active physical branch before activating this showroom.",
        },
      ]
    );
  }

  return summary;
}

