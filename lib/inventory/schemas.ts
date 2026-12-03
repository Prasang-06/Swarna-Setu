import { z } from "zod";

export const catalogueInventoryPolicyUpdateSchema = z.object({
  lowStockThresholdDefault: z
    .number()
    .int("Threshold must be a whole number.")
    .min(0, "Threshold cannot be negative.")
    .max(10000, "Threshold cannot exceed 10,000."),
  requireModerationBeforePublish: z.boolean(),
  requireCategoryForPublish: z.boolean(),
  requireImageForPublish: z.boolean(),
  allowPublicDisplayWhenOutOfStock: z.boolean(),
  autoDeriveAvailabilityFromInventory: z.boolean(),
  reason: z.string().trim().min(3, "Provide a brief audit reason (min 3 chars).").max(500),
});

export type CatalogueInventoryPolicyUpdateInput = z.infer<
  typeof catalogueInventoryPolicyUpdateSchema
>;

export const inventoryAdjustmentActionEnum = z.enum([
  "restock",
  "manual_set",
  "manual_delta",
  "damage_loss",
  "reservation_hold",
  "reservation_release",
]);

export type InventoryAdjustmentAction = z.infer<typeof inventoryAdjustmentActionEnum>;

export const inventoryAdjustmentInputSchema = z.object({
  branchId: z.string().uuid("Invalid branch identifier.").optional().nullable(),
  action: inventoryAdjustmentActionEnum,
  quantity: z
    .number({ invalid_type_error: "Quantity must be an integer." })
    .int("Stock quantity must be a whole integer.")
    .min(-1000000)
    .max(1000000),
  reason: z
    .string({ required_error: "Adjustment reason is required." })
    .trim()
    .min(3, "Reason must be at least 3 characters.")
    .max(500, "Reason cannot exceed 500 characters."),
  referenceCode: z.string().trim().max(120).optional().nullable(),
  lowStockThreshold: z
    .number()
    .int("Threshold must be a whole integer.")
    .min(0, "Threshold cannot be negative.")
    .max(100000)
    .optional()
    .nullable(),
  binLocation: z.string().trim().max(120, "Bin location cannot exceed 120 characters.").optional().nullable(),
});

export type InventoryAdjustmentInput = z.infer<typeof inventoryAdjustmentInputSchema>;

export const branchTransferInputSchema = z.object({
  fromBranchId: z.string().uuid("Invalid source branch identifier.").optional().nullable(),
  toBranchId: z.string().uuid("Invalid destination branch identifier.").optional().nullable(),
  quantity: z
    .number({ invalid_type_error: "Transfer quantity must be a positive integer." })
    .int("Transfer quantity must be a whole integer.")
    .positive("Transfer quantity must be at least 1.")
    .max(1000000),
  reason: z
    .string({ required_error: "Transfer reason is required." })
    .trim()
    .min(3, "Transfer reason must be at least 3 characters.")
    .max(500, "Reason cannot exceed 500 characters."),
  referenceCode: z.string().trim().max(120).optional().nullable(),
});

export type BranchTransferInput = z.infer<typeof branchTransferInputSchema>;

export const productInventorySettingsSchema = z.object({
  stockMode: z.enum(["standard", "made_to_order", "custom_order", "on_enquiry", "unquantified"]),
  trackInventory: z.boolean().optional(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export type ProductInventorySettingsInput = z.infer<typeof productInventorySettingsSchema>;

