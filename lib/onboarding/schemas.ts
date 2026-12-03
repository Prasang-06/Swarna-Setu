import { z } from "zod";
import type { ErrorIssue } from "@/lib/errors/app-error";

export const BUSINESS_ENTITY_TYPES = [
  "proprietorship",
  "partnership",
  "llp",
  "private_limited",
  "public_limited",
  "huf",
  "other",
] as const;

export type BusinessEntityType = (typeof BUSINESS_ENTITY_TYPES)[number];

export const BUSINESS_ENTITY_TYPE_LABELS: Record<BusinessEntityType, string> = {
  proprietorship: "Sole Proprietorship",
  partnership: "Registered Partnership Firm",
  llp: "Limited Liability Partnership (LLP)",
  private_limited: "Private Limited Company",
  public_limited: "Public Limited Company",
  huf: "Hindu Undivided Family (HUF)",
  other: "Other Registered Craft / Guild Entity",
};

export const KYC_DOCUMENT_TYPES = [
  "gst_certificate",
  "pan_card",
  "bis_hallmark_license",
  "business_registration",
  "address_proof",
  "proprietor_identity",
  "authorization_letter",
  "other",
] as const;

export type KycDocumentType = (typeof KYC_DOCUMENT_TYPES)[number];

export const KYC_DOCUMENT_TYPE_LABELS: Record<KycDocumentType, string> = {
  gst_certificate: "GST Registration Certificate",
  pan_card: "Business / Proprietor PAN Card",
  bis_hallmark_license: "BIS Hallmarking Registration / Licence",
  business_registration: "Shop Act / Incorporation / Firm Registration",
  address_proof: "Showroom Premises Address Proof",
  proprietor_identity: "Authorized Signatory Photo ID",
  authorization_letter: "Showroom Authorization Letter",
  other: "Supporting Compliance Document",
};

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
export const BIS_LICENSE_REGEX = /^[A-Z0-9\/_-]{4,64}$/;

export function emptyStringToNull(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed === "" ? null : trimmed;
  }
  return val;
}

export function normalizeUpperOrNull(val: unknown): unknown {
  const cleaned = emptyStringToNull(val);
  if (typeof cleaned === "string") {
    return cleaned.replace(/\s+/g, "").toUpperCase();
  }
  return cleaned;
}

export function normalizePhoneString(val: unknown): unknown {
  const cleaned = emptyStringToNull(val);
  if (typeof cleaned === "string") {
    return cleaned.replace(/\s+/g, " ").trim();
  }
  return cleaned;
}

export function isValidPhoneFormat(value: string): boolean {
  const compact = value.replace(/[\s()-]/g, "");
  return /^\+?[0-9]{10,15}$/.test(compact);
}

const optionalTrimmedText = (maxLen: number, label: string) =>
  z.preprocess(
    emptyStringToNull,
    z.string().max(maxLen, `${label} must be ${maxLen} characters or fewer.`).nullable().optional()
  );

const optionalPhoneField = z.preprocess(
  normalizePhoneString,
  z
    .string()
    .refine(isValidPhoneFormat, "Please enter a valid 10–15 digit showroom contact number.")
    .nullable()
    .optional()
);

const requiredPhoneField = z.preprocess(
  normalizePhoneString,
  z
    .string({ required_error: "Showroom contact phone is required." })
    .refine(isValidPhoneFormat, "Please enter a valid 10–15 digit showroom contact number.")
);

const optionalEmailField = z.preprocess(
  (v) => {
    const c = emptyStringToNull(v);
    return typeof c === "string" ? c.toLowerCase() : c;
  },
  z.string().email("Please enter a valid business email address.").nullable().optional()
);

const optionalGstinField = z.preprocess(
  normalizeUpperOrNull,
  z
    .string()
    .regex(
      GSTIN_REGEX,
      "GSTIN must match the 15-character Indian GSTIN format (e.g. 27AABCU9603R1ZM)."
    )
    .nullable()
    .optional()
);

const optionalPanField = z.preprocess(
  normalizeUpperOrNull,
  z
    .string()
    .regex(PAN_REGEX, "PAN must match the 10-character Indian PAN format (e.g. AABCU9603R).")
    .nullable()
    .optional()
);

const optionalBisLicenseField = z.preprocess(
  (v) => {
    const c = emptyStringToNull(v);
    return typeof c === "string" ? c.trim().toUpperCase() : c;
  },
  z
    .string()
    .regex(
      BIS_LICENSE_REGEX,
      "BIS hallmark licence must be 4–64 alphanumeric characters (A-Z, 0-9, -, _, /)."
    )
    .nullable()
    .optional()
);

const optionalPincodeField = z.preprocess(
  (v) => {
    const c = emptyStringToNull(v);
    return typeof c === "string" ? c.replace(/\s+/g, "") : c;
  },
  z
    .string()
    .regex(PINCODE_REGEX, "PIN code must be a valid 6-digit Indian postal code.")
    .nullable()
    .optional()
);

const optionalEntityTypeField = z.preprocess(
  emptyStringToNull,
  z.enum(BUSINESS_ENTITY_TYPES).nullable().optional()
);

const optionalWebsiteField = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .url("Website URL must include http:// or https://.")
    .refine((val) => /^https?:\/\//i.test(val), "Website URL must begin with http:// or https://.")
    .nullable()
    .optional()
);

const optionalIsoDateField = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Validity date must follow YYYY-MM-DD format.")
    .refine((val) => !Number.isNaN(Date.parse(`${val}T00:00:00Z`)), "Invalid calendar date.")
    .nullable()
    .optional()
);

export const registerSellerInputSchema = z.object({
  ownerName: z
    .string()
    .trim()
    .min(2, "Proprietor or authorized contact name must be at least 2 characters.")
    .max(120, "Name must be 120 characters or fewer."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid business email address."),
  phone: requiredPhoneField,
  shopName: z
    .string()
    .trim()
    .min(2, "Showroom display name must be at least 2 characters.")
    .max(160, "Showroom display name must be 160 characters or fewer."),
  legalName: optionalTrimmedText(200, "Legal business name"),
  businessEntityType: optionalEntityTypeField,
  locality: z
    .string()
    .trim()
    .min(2, "Showroom locality / area is required.")
    .max(120, "Locality must be 120 characters or fewer."),
  address: optionalTrimmedText(500, "Registered business address"),
  city: optionalTrimmedText(100, "City"),
  state: optionalTrimmedText(100, "State"),
  pincode: optionalPincodeField,
  gstin: optionalGstinField,
  pan: optionalPanField,
  bisHallmarkLicense: optionalBisLicenseField,
  password: z
    .string()
    .min(6, "Workspace password must be at least 6 characters.")
    .max(128, "Password must be 128 characters or fewer."),
  submitImmediately: z.boolean().optional().default(true),
});

export type RegisterSellerOnboardingInput = z.input<typeof registerSellerInputSchema>;

export const startAuthenticatedOnboardingSchema = registerSellerInputSchema.omit({
  password: true,
});

export type StartAuthenticatedOnboardingInput = z.input<typeof startAuthenticatedOnboardingSchema>;

export const shopOnboardingDraftSchema = z.object({
  currentStep: z.number().int().min(1).max(4).optional(),
  tradeDisplayName: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .min(2, "Showroom display name must be at least 2 characters.")
      .max(160, "Showroom display name must be 160 characters or fewer.")
      .optional()
  ),
  legalBusinessName: optionalTrimmedText(200, "Legal business name"),
  businessEntityType: optionalEntityTypeField,
  gstin: optionalGstinField,
  pan: optionalPanField,
  bisHallmarkLicense: optionalBisLicenseField,
  bisHallmarkAuthority: optionalTrimmedText(120, "BIS issuing office"),
  bisHallmarkValidUntil: optionalIsoDateField,
  registeredAddressLine1: optionalTrimmedText(300, "Registered street address"),
  registeredAddressLine2: optionalTrimmedText(300, "Registered address line 2"),
  locality: optionalTrimmedText(120, "Locality / area"),
  city: optionalTrimmedText(100, "City"),
  state: optionalTrimmedText(100, "State"),
  pincode: optionalPincodeField,
  contactPersonName: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .min(2, "Primary contact person name must be at least 2 characters.")
      .max(120, "Primary contact person name must be 120 characters or fewer.")
      .nullable()
      .optional()
  ),
  contactPhone: optionalPhoneField,
  contactEmail: optionalEmailField,
  websiteUrl: optionalWebsiteField,
  businessSummary: optionalTrimmedText(3000, "Showroom overview"),
  onboardingNotes: optionalTrimmedText(1500, "Onboarding notes"),
  declarationAccepted: z.boolean().optional(),
});

export type ShopOnboardingDraftInput = z.input<typeof shopOnboardingDraftSchema>;

export const shopOnboardingSubmitSchema = z.object({
  tradeDisplayName: z
    .string({ required_error: "Showroom display name is required before submission." })
    .trim()
    .min(2, "Showroom display name must be at least 2 characters.")
    .max(160, "Showroom display name must be 160 characters or fewer."),
  legalBusinessName: optionalTrimmedText(200, "Legal business name"),
  businessEntityType: optionalEntityTypeField,
  gstin: optionalGstinField,
  pan: optionalPanField,
  bisHallmarkLicense: optionalBisLicenseField,
  bisHallmarkAuthority: optionalTrimmedText(120, "BIS issuing office"),
  bisHallmarkValidUntil: optionalIsoDateField,
  registeredAddressLine1: z
    .string({ required_error: "Registered street address is required before submission." })
    .trim()
    .min(4, "Please provide a complete registered showroom street address (min. 4 characters).")
    .max(300, "Registered street address must be 300 characters or fewer."),
  registeredAddressLine2: optionalTrimmedText(300, "Registered address line 2"),
  locality: z
    .string({ required_error: "Showroom locality / area is required before submission." })
    .trim()
    .min(2, "Showroom locality / area must be at least 2 characters.")
    .max(120, "Locality must be 120 characters or fewer."),
  city: z
    .string({ required_error: "City is required before submission." })
    .trim()
    .min(2, "City must be at least 2 characters.")
    .max(100, "City must be 100 characters or fewer."),
  state: z
    .string({ required_error: "State is required before submission." })
    .trim()
    .min(2, "State must be at least 2 characters.")
    .max(100, "State must be 100 characters or fewer."),
  pincode: z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\s+/g, "").trim() : v),
    z
      .string({ required_error: "6-digit PIN code is required before submission." })
      .regex(PINCODE_REGEX, "PIN code must be a valid 6-digit Indian postal code.")
  ),
  contactPersonName: z
    .string({ required_error: "Primary contact person name is required before submission." })
    .trim()
    .min(2, "Primary contact person name must be at least 2 characters.")
    .max(120, "Primary contact person name must be 120 characters or fewer."),
  contactPhone: requiredPhoneField,
  contactEmail: z
    .string({ required_error: "Business contact email is required before submission." })
    .trim()
    .toLowerCase()
    .email("Please enter a valid business contact email address."),
  websiteUrl: optionalWebsiteField,
  businessSummary: optionalTrimmedText(3000, "Showroom overview"),
  onboardingNotes: optionalTrimmedText(1500, "Onboarding notes"),
  declarationAccepted: z.literal(true, {
    errorMap: () => ({
      message: "Please confirm the accuracy declaration before submitting your showroom for review.",
    }),
  }),
});

export type ShopOnboardingSubmitInput = z.input<typeof shopOnboardingSubmitSchema>;

export const kycDocumentMetadataSchema = z.object({
  documentType: z.enum(KYC_DOCUMENT_TYPES, {
    errorMap: () => ({ message: "Please select a valid KYC document category." }),
  }),
  documentTitle: optionalTrimmedText(160, "Document title"),
  documentReference: optionalTrimmedText(80, "Document reference number"),
  notes: optionalTrimmedText(500, "Document notes"),
});

export type KycDocumentMetadataInput = z.input<typeof kycDocumentMetadataSchema>;

export function mapZodIssuesToFieldIssues(error: z.ZodError): ErrorIssue[] {
  return error.issues.map((issue) => ({
    field: issue.path.join(".") || "form",
    code: "INVALID_FIELD",
    message: issue.message,
  }));
}
