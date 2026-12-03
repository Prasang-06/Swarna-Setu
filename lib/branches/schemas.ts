import { z } from "zod";
import type { ErrorIssue } from "@/lib/errors/app-error";
import {
  PINCODE_REGEX,
  emptyStringToNull,
  isValidPhoneFormat,
  normalizePhoneString,
} from "@/lib/onboarding/schemas";

const STRICT_DECIMAL_COORD_REGEX = /^[+-]?\d+(\.\d+)?$/;

function preprocessCoordinate(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed === "") return null;
    if (!STRICT_DECIMAL_COORD_REGEX.test(trimmed)) {
      return Number.NaN;
    }
    return Number(trimmed);
  }
  return val;
}

function roundCoord6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

const optionalLatitudeSchema = z.preprocess(
  preprocessCoordinate,
  z
    .number({ invalid_type_error: "GPS latitude must be a valid decimal number." })
    .finite("GPS latitude must be a finite coordinate.")
    .min(-90, "GPS latitude must be between -90 and 90 degrees.")
    .max(90, "GPS latitude must be between -90 and 90 degrees.")
    .transform(roundCoord6)
    .nullable()
    .optional()
);

const optionalLongitudeSchema = z.preprocess(
  preprocessCoordinate,
  z
    .number({ invalid_type_error: "GPS longitude must be a valid decimal number." })
    .finite("GPS longitude must be a finite coordinate.")
    .min(-180, "GPS longitude must be between -180 and 180 degrees.")
    .max(180, "GPS longitude must be between -180 and 180 degrees.")
    .transform(roundCoord6)
    .nullable()
    .optional()
);

const branchNameField = z
  .string({ required_error: "Branch name is required." })
  .trim()
  .min(2, "Branch name must be at least 2 characters.")
  .max(160, "Branch name must be 160 characters or fewer.");

const branchAddressField = z
  .string({ required_error: "Street address is required." })
  .trim()
  .min(4, "Street address must be at least 4 characters.")
  .max(500, "Street address must be 500 characters or fewer.");

const branchLocalityField = z
  .string({ required_error: "Locality or market area is required." })
  .trim()
  .min(2, "Locality or market area must be at least 2 characters.")
  .max(120, "Locality must be 120 characters or fewer.");

const branchCityField = z
  .string({ required_error: "City is required." })
  .trim()
  .min(2, "City must be at least 2 characters.")
  .max(100, "City must be 100 characters or fewer.");

const branchStateField = z
  .string({ required_error: "State is required." })
  .trim()
  .min(2, "State must be at least 2 characters.")
  .max(100, "State must be 100 characters or fewer.");

const branchPincodeField = z
  .string({ required_error: "6-digit PIN code is required." })
  .trim()
  .regex(PINCODE_REGEX, "Please enter a valid 6-digit Indian PIN code (e.g. 440010).");

const branchPhoneField = z.preprocess(
  normalizePhoneString,
  z
    .string({ required_error: "Branch contact phone is required." })
    .refine(isValidPhoneFormat, "Please enter a valid 10–15 digit branch contact phone number.")
);

const optionalCollectionInstructionsField = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .max(1000, "Collection desk instructions must be 1000 characters or fewer.")
    .nullable()
    .optional()
);

export const branchCreateSchema = z
  .object({
    name: branchNameField,
    address: branchAddressField,
    locality: branchLocalityField,
    city: branchCityField,
    state: branchStateField,
    pincode: branchPincodeField,
    latitude: optionalLatitudeSchema,
    longitude: optionalLongitudeSchema,
    contactPhone: branchPhoneField,
    collectionInstructions: optionalCollectionInstructionsField,
    isPrimary: z.boolean().optional().default(false),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasLat = data.latitude !== undefined && data.latitude !== null;
    const hasLon = data.longitude !== undefined && data.longitude !== null;
    if (hasLat !== hasLon) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasLat ? "longitude" : "latitude"],
        message: "Provide both GPS latitude and longitude together, or leave both blank.",
      });
    }
  });

export const branchUpdateSchema = z
  .object({
    name: branchNameField.optional(),
    address: branchAddressField.optional(),
    locality: branchLocalityField.optional(),
    city: branchCityField.optional(),
    state: branchStateField.optional(),
    pincode: branchPincodeField.optional(),
    latitude: optionalLatitudeSchema,
    longitude: optionalLongitudeSchema,
    contactPhone: branchPhoneField.optional(),
    collectionInstructions: optionalCollectionInstructionsField,
    isPrimary: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const latProvided = data.latitude !== undefined;
    const lonProvided = data.longitude !== undefined;
    if (latProvided && lonProvided) {
      const hasLat = data.latitude !== null;
      const hasLon = data.longitude !== null;
      if (hasLat !== hasLon) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [hasLat ? "longitude" : "latitude"],
          message: "Provide both GPS latitude and longitude together, or clear both.",
        });
      }
    }
  });

export const branchStatusChangeSchema = z
  .object({
    isActive: z.boolean({ required_error: "Target active flag (isActive) is required." }),
    reason: z.preprocess(
      emptyStringToNull,
      z.string().max(300, "Status change note must be 300 characters or fewer.").nullable().optional()
    ),
  })
  .strict();

export type BranchCreateInput = z.infer<typeof branchCreateSchema>;
export type BranchUpdateInput = z.infer<typeof branchUpdateSchema>;
export type BranchStatusChangeInput = z.infer<typeof branchStatusChangeSchema>;

export function mapZodBranchIssues(issues: z.ZodIssue[]): ErrorIssue[] {
  return issues.map((issue) => {
    const field =
      issue.path.length > 0
        ? issue.path.join(".")
        : issue.code === "unrecognized_keys" && "keys" in issue && Array.isArray(issue.keys)
        ? issue.keys.join(", ")
        : "branch";

    return {
      field,
      code: "INVALID_FIELD",
      message: issue.message,
    };
  });
}
