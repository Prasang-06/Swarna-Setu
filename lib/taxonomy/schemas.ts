import { z } from "zod";
import {
  ATTRIBUTE_DATA_TYPES,
  ATTRIBUTE_GROUPS,
  PRICING_OVERLAP_KEYS,
  TAXONOMY_LEVELS,
} from "./types";

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ATTR_CODE_REGEX = /^[a-z][a-z0-9_]*$/;

export const taxonomyLevelEnum = z.enum(TAXONOMY_LEVELS);
export const attributeGroupEnum = z.enum(ATTRIBUTE_GROUPS);
export const attributeDataTypeEnum = z.enum(ATTRIBUTE_DATA_TYPES);
export const pricingOverlapKeyEnum = z.enum(PRICING_OVERLAP_KEYS);

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeAttributeCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

const optionalImageUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine(
    (v) => v === "" || v.startsWith("/") || /^https?:\/\//i.test(v),
    "Category image path must start with '/' or 'https://'."
  )
  .optional()
  .nullable();

export const categoryCreateSchema = z.object({
  name: z
    .string({ required_error: "Category name is required." })
    .trim()
    .min(2, "Category name must be at least 2 characters.")
    .max(100, "Category name cannot exceed 100 characters."),
  slug: z
    .string({ required_error: "Category slug is required." })
    .trim()
    .min(2, "Slug must be at least 2 characters.")
    .max(100, "Slug cannot exceed 100 characters.")
    .transform((v) => v.toLowerCase())
    .refine((v) => SLUG_REGEX.test(v), "Slug must use lowercase letters, numbers, and hyphens."),
  parentId: z.string().uuid("Invalid parent category ID.").optional().nullable(),
  taxonomyLevel: taxonomyLevelEnum.default("category"),
  description: z.string().trim().max(1000).optional().nullable(),
  imageUrl: optionalImageUrlSchema,
  sortOrder: z.number().int().min(0).max(100000).default(0),
  isActive: z.boolean().default(true),
});

export const categoryUpdateSchema = categoryCreateSchema.partial();

export const attributeValidationRulesSchema = z
  .object({
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    integerOnly: z.boolean().optional(),
    decimalPlaces: z.number().int().min(0).max(6).optional(),
    minLength: z.number().int().min(0).max(500).optional(),
    maxLength: z.number().int().min(1).max(2000).optional(),
    pattern: z.string().max(300).optional(),
    patternMessage: z.string().max(250).optional(),
    uppercase: z.boolean().optional(),
  })
  .passthrough()
  .default({});

export const attributeOptionInputSchema = z.object({
  value: z
    .string({ required_error: "Option value is required." })
    .trim()
    .min(1, "Option value is required.")
    .max(120, "Option value cannot exceed 120 characters."),
  label: z
    .string({ required_error: "Option label is required." })
    .trim()
    .min(1, "Option label is required.")
    .max(120, "Option label cannot exceed 120 characters."),
  sortOrder: z.number().int().min(0).max(100000).default(0),
  isActive: z.boolean().default(true),
});

export const attributeDefinitionCreateSchema = z.object({
  code: z
    .string({ required_error: "Attribute code is required." })
    .trim()
    .min(2, "Attribute code must be at least 2 characters.")
    .max(80, "Attribute code cannot exceed 80 characters.")
    .transform((v) => v.toLowerCase())
    .refine(
      (v) => ATTR_CODE_REGEX.test(v),
      "Attribute code must start with a lowercase letter and contain only lowercase letters, numbers, or underscores."
    ),
  label: z
    .string({ required_error: "Attribute label is required." })
    .trim()
    .min(1, "Attribute label is required.")
    .max(120, "Attribute label cannot exceed 120 characters."),
  description: z.string().trim().max(500).optional().nullable(),
  attributeGroup: attributeGroupEnum,
  dataType: attributeDataTypeEnum,
  unitOptions: z.array(z.string().trim().min(1).max(24)).max(20).default([]),
  defaultUnit: z.string().trim().max(24).optional().nullable(),
  validationRules: attributeValidationRulesSchema,
  pricingOverlapKey: pricingOverlapKeyEnum.optional().nullable(),
  isFilterable: z.boolean().default(true),
  isPublic: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(100000).default(0),
  isActive: z.boolean().default(true),
  initialOptions: z.array(attributeOptionInputSchema).optional(),
});

export const attributeDefinitionUpdateSchema = attributeDefinitionCreateSchema
  .omit({ code: true, dataType: true, initialOptions: true })
  .partial();

export const categoryAttributeBindingSchema = z.object({
  categoryId: z.string().uuid("Valid taxonomy category ID is required."),
  attributeId: z.string().uuid("Valid attribute definition ID is required."),
  isRequired: z.boolean().default(false),
  inheritToChildren: z.boolean().default(true),
  displayOrder: z.number().int().min(0).max(100000).default(0),
  isActive: z.boolean().default(true),
});

