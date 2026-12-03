export const TAXONOMY_LEVELS = ["category", "subcategory", "product_type"] as const;
export type TaxonomyLevel = (typeof TAXONOMY_LEVELS)[number];

export const ATTRIBUTE_GROUPS = [
  "material_metal",
  "stones",
  "physical",
  "characteristics",
] as const;
export type AttributeGroup = (typeof ATTRIBUTE_GROUPS)[number];

export const ATTRIBUTE_GROUP_LABELS: Record<AttributeGroup, string> = {
  material_metal: "Material & Metal Specifications",
  stones: "Stones & Embellishments",
  physical: "Physical Dimensions & Sizing",
  characteristics: "Craft, Occasion & Classification",
};

export const ATTRIBUTE_DATA_TYPES = [
  "text",
  "number",
  "boolean",
  "single_select",
  "multi_select",
  "measurement",
  "date",
] as const;
export type AttributeDataType = (typeof ATTRIBUTE_DATA_TYPES)[number];

export const PRICING_OVERLAP_KEYS = [
  "metal_type",
  "purity_code",
  "metal_finish",
  "net_metal_weight",
  "gross_weight",
] as const;
export type PricingOverlapKey = (typeof PRICING_OVERLAP_KEYS)[number];

export interface AttributeValidationRules {
  min?: number;
  max?: number;
  integerOnly?: boolean;
  decimalPlaces?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  patternMessage?: string;
  uppercase?: boolean;
}

export interface AttributeOptionDTO {
  id: string;
  attributeId: string;
  value: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface AttributeDefinitionDTO {
  id: string;
  code: string;
  label: string;
  description: string | null;
  attributeGroup: AttributeGroup;
  dataType: AttributeDataType;
  unitOptions: string[];
  defaultUnit: string | null;
  validationRules: AttributeValidationRules;
  pricingOverlapKey: PricingOverlapKey | null;
  isFilterable: boolean;
  isPublic: boolean;
  sortOrder: number;
  isActive: boolean;
  options: AttributeOptionDTO[];
}

export interface CategoryAttributeBindingDTO {
  id: string;
  categoryId: string;
  attributeId: string;
  isRequired: boolean;
  inheritToChildren: boolean;
  displayOrder: number;
  isActive: boolean;
}

export interface EffectiveCategoryAttributeDTO {
  attribute: AttributeDefinitionDTO;
  isRequired: boolean;
  displayOrder: number;
  sourceCategoryId: string;
  sourceCategoryName: string;
  inherited: boolean;
}

export interface TaxonomyNodeDTO {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  taxonomyLevel: TaxonomyLevel;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount?: number;
  directProductCount?: number;
}

export interface TaxonomyBreadcrumbItem {
  id: string;
  name: string;
  slug: string;
  taxonomyLevel: TaxonomyLevel;
  isActive: boolean;
}

export interface ProductTaxonomyDTO {
  assignedCategoryId: string | null;
  category: TaxonomyBreadcrumbItem | null;
  subcategory: TaxonomyBreadcrumbItem | null;
  productType: TaxonomyBreadcrumbItem | null;
  path: TaxonomyBreadcrumbItem[];
  displayPath: string;
  hasInactiveNode: boolean;
}

export interface TaxonomyTreeProductTypeNode extends TaxonomyNodeDTO {
  taxonomyLevel: "product_type";
}

export interface TaxonomyTreeSubcategoryNode extends TaxonomyNodeDTO {
  taxonomyLevel: "subcategory";
  productTypes: TaxonomyNodeDTO[];
}

export interface TaxonomyTreeRootNode extends TaxonomyNodeDTO {
  taxonomyLevel: "category";
  subcategories: TaxonomyTreeSubcategoryNode[];
}

export interface TaxonomyTreeDTO {
  nodes: TaxonomyNodeDTO[];
  roots: TaxonomyTreeRootNode[];
}

export interface SerializedProductAttributeValue {
  attributeId: string;
  code: string;
  label: string;
  attributeGroup: AttributeGroup;
  dataType: AttributeDataType;
  value: string | number | boolean | string[] | null;
  unit: string | null;
  displayValue: string;
  isRequiredInCategory: boolean;
  isCompatibleWithCategory: boolean;
  isActiveDefinition: boolean;
  pricingOverlapKey: PricingOverlapKey | null;
}

export interface PricingOverlapHint {
  attributeCode: string;
  pricingOverlapKey: PricingOverlapKey;
  attributeLabel: string;
  descriptiveValue: string | null;
  pricingEngineValue: string | null;
  matches: boolean;
}

export type AttributeInputMap = Record<
  string,
  | string
  | number
  | boolean
  | string[]
  | null
  | {
      value: string | number | boolean | string[] | null;
      unit?: string | null;
    }
>;

