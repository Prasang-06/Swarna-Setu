import { z } from "zod";
import { ENQUIRY_STATUSES } from "./state-machine";

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .optional()
    .nullable();

export const productEnquiryInputSchema = z.object({
  shopId: z.string().uuid("Invalid showroom identifier."),
  productId: z.string().uuid("Invalid product identifier.").optional().nullable(),
  customerName: z
    .string()
    .trim()
    .min(2, "Customer name must be at least 2 characters.")
    .max(120)
    .optional(),
  customerEmail: z
    .string()
    .trim()
    .email("Valid email address is required.")
    .max(180)
    .optional(),
  customerPhone: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(
      z
        .string()
        .min(10, "Valid phone number (10+ characters) is required.")
        .max(20)
        .nullable()
    )
    .optional()
    .nullable(),
  subject: optionalTrimmedString(160),
  message: z
    .string()
    .trim()
    .min(5, "Enquiry message must be at least 5 characters.")
    .max(2500, "Enquiry message cannot exceed 2500 characters."),
  enquiryType: z.enum(["product_enquiry", "custom_design"]).default("product_enquiry"),
  metadata: z.record(z.unknown()).default({}),
  // Explicitly present so spoofed client user attribution fails fail-closed if passed
  customerId: z.string().optional(),
  userId: z.string().optional(),
});

export type ProductEnquiryInput = z.infer<typeof productEnquiryInputSchema>;

export const customJewelleryRequestInputSchema = z
  .object({
    shopIds: z
      .array(z.string().uuid("Invalid showroom identifier."))
      .max(3, "You may route a bespoke request to at most 3 showrooms at once.")
      .default([]),
    categoryId: z.string().uuid("Invalid category identifier.").optional().nullable(),
    subcategoryId: z.string().uuid("Invalid subcategory identifier.").optional().nullable(),
    productTypeId: z.string().uuid("Invalid product type identifier.").optional().nullable(),
    jewelleryType: optionalTrimmedString(120),
    metalPreference: optionalTrimmedString(80),
    purityPreference: optionalTrimmedString(60),
    stonePreference: optionalTrimmedString(140),
    designDescription: z
      .string()
      .trim()
      .min(10, "Please describe what you would like crafted (at least 10 characters).")
      .max(3500, "Design description cannot exceed 3500 characters."),
    occasion: optionalTrimmedString(100),
    approxWeightGrams: z
      .union([z.number(), z.string()])
      .transform((v) => {
        if (v === null || v === undefined || String(v).trim() === "") return null;
        const num = Number(String(v).trim());
        return Number.isFinite(num) ? num : NaN;
      })
      .refine((v) => v === null || (!Number.isNaN(v) && v > 0 && v <= 5000), {
        message: "Approximate weight in grams must be between 0.1g and 5000g.",
      })
      .optional()
      .nullable(),
    weightNotes: optionalTrimmedString(240),
    budgetMin: z
      .union([z.number(), z.string()])
      .transform((v) => {
        if (v === null || v === undefined || String(v).trim() === "") return null;
        const num = Number(String(v).trim());
        return Number.isFinite(num) ? num : NaN;
      })
      .refine((v) => v === null || (!Number.isNaN(v) && v >= 0 && v <= 100000000), {
        message: "Minimum budget must be non-negative.",
      })
      .optional()
      .nullable(),
    budgetMax: z
      .union([z.number(), z.string()])
      .transform((v) => {
        if (v === null || v === undefined || String(v).trim() === "") return null;
        const num = Number(String(v).trim());
        return Number.isFinite(num) ? num : NaN;
      })
      .refine((v) => v === null || (!Number.isNaN(v) && v >= 0 && v <= 100000000), {
        message: "Maximum budget must be non-negative.",
      })
      .optional()
      .nullable(),
    budgetLabel: optionalTrimmedString(120),
    preferredContact: z.enum(["phone", "email", "either"]).default("phone"),
    additionalRequirements: optionalTrimmedString(1500),
    isPartial: z.boolean().default(false),
    customerPhone: optionalTrimmedString(20),
    customerId: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.budgetMin !== null &&
      data.budgetMin !== undefined &&
      data.budgetMax !== null &&
      data.budgetMax !== undefined &&
      data.budgetMax < data.budgetMin
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["budgetMax"],
        message: "Maximum budget cannot be lower than minimum budget.",
      });
    }
  });

export type CustomJewelleryRequestInput = z.infer<typeof customJewelleryRequestInputSchema>;

export const updateEnquiryStatusInputSchema = z.object({
  status: z.enum(ENQUIRY_STATUSES),
  sellerResponse: optionalTrimmedString(2500),
  expectedVersion: z.number().int().min(1).optional(),
  reason: optionalTrimmedString(300),
});

export const addInternalNoteInputSchema = z.object({
  enquiryId: z.string().uuid("Invalid enquiry identifier."),
  noteBody: z
    .string()
    .trim()
    .min(2, "Internal note must contain at least 2 characters.")
    .max(2000, "Internal note cannot exceed 2000 characters."),
});

export const assignEnquiryMemberInputSchema = z.object({
  enquiryId: z.string().uuid("Invalid enquiry identifier."),
  assignedMembershipId: z.string().uuid("Invalid showroom member identifier.").nullable(),
  expectedVersion: z.number().int().min(1).optional(),
});

export const customerQuotationDecisionSchema = z.object({
  quotationId: z.string().uuid("Invalid quotation identifier."),
  message: optionalTrimmedString(1200),
  expectedVersion: z.number().int().min(1).optional(),
});

export const customerQuotationRevisionRequestSchema = z.object({
  quotationId: z.string().uuid("Invalid quotation identifier."),
  message: z
    .string()
    .trim()
    .min(5, "Please explain what you would like revised in this quotation.")
    .max(1200, "Revision request note cannot exceed 1200 characters."),
  expectedVersion: z.number().int().min(1).optional(),
});

export const sellerQuotationDraftInputSchema = z.object({
  quotationId: z.string().uuid("Invalid quotation identifier.").optional().nullable(),
  enquiryId: z.string().uuid("Valid enquiry identifier is required."),
  pricingMode: z.enum(["dynamic_metal", "manual_fixed", "custom_quote"]),
  metalType: z.enum(["gold", "silver", "platinum", "diamond", "gemstone", "fashion", "other"]).default("gold"),
  purityCode: optionalTrimmedString(20),
  metalFinishNote: optionalTrimmedString(200),
  netMetalWeight: optionalTrimmedString(30),
  makingChargeType: z.enum(["percentage", "per_gram", "flat"]).default("percentage"),
  makingChargeValue: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).default("0"),
  wastageType: z.enum(["none", "percentage", "per_gram"]).default("none"),
  wastageValue: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).default("0"),
  stoneValue: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).default("0"),
  otherCharges: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).default("0"),
  otherChargesLabel: optionalTrimmedString(120),
  localPremiumPerGram: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).default("0"),
  manualAdjustedTotal: optionalTrimmedString(30),
  adjustmentReason: optionalTrimmedString(400),
  validityHours: z.number().min(1).max(720).optional(),
  sellerNotes: optionalTrimmedString(1000),
  proposedDesignDetails: optionalTrimmedString(2000),
  allowStaleRateOverride: z.boolean().default(false),
});

export const withdrawQuotationInputSchema = z.object({
  quotationId: z.string().uuid("Invalid quotation identifier."),
  reason: optionalTrimmedString(400),
  expectedVersion: z.number().int().min(1).optional(),
});

export const submitEngagementReportInputSchema = z
  .object({
    enquiryId: z.string().uuid("Invalid enquiry identifier.").optional().nullable(),
    customRequestId: z.string().uuid("Invalid custom request identifier.").optional().nullable(),
    reasonCategory: z.enum([
      "inappropriate_conduct",
      "misleading_quote",
      "spam_or_abuse",
      "pricing_discrepancy",
      "other",
    ]),
    details: z
      .string()
      .trim()
      .min(10, "Please describe the issue (minimum 10 characters).")
      .max(2000, "Report details cannot exceed 2000 characters."),
  })
  .refine((d) => Boolean(d.enquiryId || d.customRequestId), {
    message: "Select an enquiry or custom request to report.",
  });

export const reviewEngagementReportInputSchema = z.object({
  reportId: z.string().uuid("Invalid report identifier."),
  status: z.enum(["under_review", "resolved", "dismissed"]),
  resolutionAction: optionalTrimmedString(120),
  adminNotes: z
    .string()
    .trim()
    .min(5, "Moderation note must be at least 5 characters.")
    .max(2000),
});

export const notificationPreferencesInputSchema = z.object({
  inAppEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  enquiryUpdates: z.boolean(),
  customRequestUpdates: z.boolean(),
  quotationUpdates: z.boolean(),
});

