// =============================================================================
// AURIVON — MODULE 09: ORDER STATE MACHINE & GOVERNANCE RULES
// =============================================================================

import { ValidationError, ForbiddenError } from "@/lib/errors/app-error";
import type { OrderStatus } from "./types";

export interface StatusTransitionRule {
  allowedFrom: OrderStatus[];
  allowedRoles: Array<"customer" | "seller" | "platform_admin" | "payment_system">;
  requiresReason?: boolean;
}

export const ORDER_TRANSITION_RULES: Record<OrderStatus, StatusTransitionRule> = {
  pending_payment: {
    allowedFrom: [],
    allowedRoles: ["customer", "payment_system"],
  },
  payment_confirmed: {
    allowedFrom: ["pending_payment"],
    allowedRoles: ["payment_system", "platform_admin"],
  },
  seller_accepted: {
    allowedFrom: ["payment_confirmed"],
    allowedRoles: ["seller", "platform_admin"],
  },
  processing: {
    allowedFrom: ["payment_confirmed", "seller_accepted"],
    allowedRoles: ["seller", "platform_admin"],
  },
  ready_for_collection: {
    allowedFrom: ["processing", "seller_accepted"],
    allowedRoles: ["seller", "platform_admin"],
  },
  ready_for_dispatch: {
    allowedFrom: ["processing", "seller_accepted"],
    allowedRoles: ["seller", "platform_admin"],
  },
  dispatched: {
    allowedFrom: ["ready_for_dispatch"],
    allowedRoles: ["seller", "platform_admin"],
  },
  in_transit: {
    allowedFrom: ["dispatched"],
    allowedRoles: ["seller", "platform_admin", "payment_system"],
  },
  out_for_delivery: {
    allowedFrom: ["in_transit", "dispatched", "delivery_attempt_failed"],
    allowedRoles: ["seller", "platform_admin", "payment_system"],
  },
  delivery_attempt_failed: {
    allowedFrom: ["out_for_delivery", "in_transit"],
    allowedRoles: ["seller", "platform_admin", "payment_system"],
    requiresReason: true,
  },
  delivered: {
    allowedFrom: ["out_for_delivery", "in_transit", "dispatched"],
    allowedRoles: ["seller", "platform_admin", "payment_system"],
  },
  completed: {
    allowedFrom: ["ready_for_collection", "delivered"],
    allowedRoles: ["seller", "platform_admin", "customer"],
  },
  return_initiated: {
    allowedFrom: ["delivered", "delivery_attempt_failed"],
    allowedRoles: ["customer", "seller", "platform_admin"],
    requiresReason: true,
  },
  returned_to_origin: {
    allowedFrom: ["return_initiated", "delivery_attempt_failed"],
    allowedRoles: ["seller", "platform_admin", "payment_system"],
  },
  cancelled: {
    allowedFrom: [
      "pending_payment",
      "payment_confirmed",
      "seller_accepted",
      "processing",
      "ready_for_collection",
      "ready_for_dispatch",
    ],
    allowedRoles: ["customer", "seller", "platform_admin"],
    requiresReason: true,
  },
  payment_failed: {
    allowedFrom: ["pending_payment"],
    allowedRoles: ["payment_system", "platform_admin"],
  },
};

export function validateOrderStateTransition(
  currentStatus: OrderStatus,
  targetStatus: OrderStatus,
  actorRole: "customer" | "seller" | "platform_admin" | "payment_system",
  reason?: string | null
): void {
  if (currentStatus === targetStatus) {
    throw new ValidationError(`Order is already in '${currentStatus}' status.`);
  }

  // Terminal states cannot transition to any other status
  if (currentStatus === "completed" || currentStatus === "cancelled") {
    throw new ValidationError(
      `Order cannot be updated from terminal status '${currentStatus}'.`
    );
  }

  const rule = ORDER_TRANSITION_RULES[targetStatus];
  if (!rule) {
    throw new ValidationError(`Unknown target order status: '${targetStatus}'.`);
  }

  if (!rule.allowedFrom.includes(currentStatus)) {
    throw new ValidationError(
      `Invalid order status transition from '${currentStatus}' to '${targetStatus}'.`
    );
  }

  if (!rule.allowedRoles.includes(actorRole)) {
    throw new ForbiddenError(
      `Role '${actorRole}' is not authorized to transition order to '${targetStatus}'.`
    );
  }

  // Customer specific cancellation restriction: customers may only cancel unpaid pending orders directly
  if (actorRole === "customer" && targetStatus === "cancelled" && currentStatus !== "pending_payment") {
    throw new ForbiddenError(
      "Paid orders cannot be cancelled directly by customers. Please submit a cancellation request for showroom/admin review."
    );
  }

  if (rule.requiresReason && (!reason || reason.trim().length < 3)) {
    throw new ValidationError(
      `A clear reason (at least 3 characters) is required when transitioning to '${targetStatus}'.`
    );
  }
}

