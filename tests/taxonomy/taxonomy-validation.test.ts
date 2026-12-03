import { describe, expect, it } from "vitest";
import {
  buildTaxonomyTree,
  compareAttributesWithPricingProfile,
  getDescendantCategoryIds,
  indexTaxonomyNodes,
  resolveEffectiveAttributesForNode,
  resolveProductTaxonomy,
  wouldCreateCategoryCycle,
} from "@/lib/taxonomy/tree";
import {
  attributeDefinitionCreateSchema,
  categoryAttributeBindingSchema,
  categoryCreateSchema,
} from "@/lib/taxonomy/schemas";
import {
  serializeProductAttributeRows,
  validateProductAttributes,
} from "@/lib/taxonomy/validator";
import type {
  AttributeDefinitionDTO,
  CategoryAttributeBindingDTO,
  TaxonomyNodeDTO,
} from "@/lib/taxonomy/types";

const NODES: TaxonomyNodeDTO[] = [
  {
    id: "cat-necklaces",
    parentId: null,
    name: "Necklaces",
    slug: "necklaces",
    description: null,
    taxonomyLevel: "category",
    imageUrl: null,
    sortOrder: 10,
    isActive: true,
  },
  {
    id: "sub-gold-necklaces",
    parentId: "cat-necklaces",
    name: "Gold Necklaces",
    slug: "gold-necklaces",
    description: null,
    taxonomyLevel: "subcategory",
    imageUrl: null,
    sortOrder: 15,
    isActive: true,
  },
  {
    id: "pt-kolhapuri-saaj",
    parentId: "sub-gold-necklaces",
    name: "Kolhapuri Saaj",
    slug: "kolhapuri-saaj",
    description: null,
    taxonomyLevel: "product_type",
    imageUrl: null,
    sortOrder: 16,
    isActive: true,
  },
  {
    id: "cat-fashion",
    parentId: null,
    name: "Fashion & Contemporary Jewellery",
    slug: "fashion-jewellery",
    description: null,
    taxonomyLevel: "category",
    imageUrl: null,
    sortOrder: 120,
    isActive: true,
  },
  {
    id: "pt-fashion-statement",
    parentId: "cat-fashion",
    name: "Fashion Statement Piece",
    slug: "fashion-statement-piece",
    description: null,
    taxonomyLevel: "product_type",
    imageUrl: null,
    sortOrder: 121,
    isActive: true,
  },
  {
    id: "sub-inactive",
    parentId: "cat-necklaces",
    name: "Archived Necklaces",
    slug: "archived-necklaces",
    description: null,
    taxonomyLevel: "subcategory",
    imageUrl: null,
    sortOrder: 99,
    isActive: false,
  },
];

const ATTRS: AttributeDefinitionDTO[] = [
  {
    id: "attr-metal",
    code: "metal_type",
    label: "Metal Type",
    description: null,
    attributeGroup: "material_metal",
    dataType: "single_select",
    unitOptions: [],
    defaultUnit: null,
    validationRules: {},
    pricingOverlapKey: "metal_type",
    isFilterable: true,
    isPublic: true,
    sortOrder: 10,
    isActive: true,
    options: [
      { id: "opt-gold", attributeId: "attr-metal", value: "gold", label: "Gold", sortOrder: 1, isActive: true },
      { id: "opt-brass", attributeId: "attr-metal", value: "brass", label: "Brass / Alloy", sortOrder: 2, isActive: true },
      { id: "opt-old-plat", attributeId: "attr-metal", value: "old_platinum", label: "Legacy Platinum", sortOrder: 9, isActive: false },
    ],
  },
  {
    id: "attr-purity",
    code: "purity",
    label: "Purity",
    description: null,
    attributeGroup: "material_metal",
    dataType: "single_select",
    unitOptions: [],
    defaultUnit: null,
    validationRules: {},
    pricingOverlapKey: "purity_code",
    isFilterable: true,
    isPublic: true,
    sortOrder: 20,
    isActive: true,
    options: [
      { id: "opt-22k", attributeId: "attr-purity", value: "22K", label: "22K (916)", sortOrder: 1, isActive: true },
      { id: "opt-18k", attributeId: "attr-purity", value: "18K", label: "18K (750)", sortOrder: 2, isActive: true },
    ],
  },
  {
    id: "attr-huid",
    code: "huid",
    label: "HUID Code",
    description: null,
    attributeGroup: "material_metal",
    dataType: "text",
    unitOptions: [],
    defaultUnit: null,
    validationRules: {
      pattern: "^[A-Z0-9]{6}$",
      patternMessage: "HUID must be a 6-character alphanumeric code.",
      uppercase: true,
    },
    pricingOverlapKey: null,
    isFilterable: false,
    isPublic: true,
    sortOrder: 30,
    isActive: true,
    options: [],
  },
  {
    id: "attr-stone-wt",
    code: "stone_weight",
    label: "Total Stone Weight",
    description: null,
    attributeGroup: "stones",
    dataType: "measurement",
    unitOptions: ["ct", "g", "mg"],
    defaultUnit: "ct",
    validationRules: { min: 0.01, max: 500 },
    pricingOverlapKey: null,
    isFilterable: false,
    isPublic: true,
    sortOrder: 40,
    isActive: true,
    options: [],
  },
  {
    id: "attr-ring-size",
    code: "ring_size",
    label: "Ring Size",
    description: null,
    attributeGroup: "physical",
    dataType: "number",
    unitOptions: [],
    defaultUnit: null,
    validationRules: { min: 4, max: 32, integerOnly: true },
    pricingOverlapKey: null,
    isFilterable: false,
    isPublic: true,
    sortOrder: 50,
    isActive: true,
    options: [],
  },
  {
    id: "attr-resizable",
    code: "is_resizable",
    label: "Resizable",
    description: null,
    attributeGroup: "physical",
    dataType: "boolean",
    unitOptions: [],
    defaultUnit: null,
    validationRules: {},
    pricingOverlapKey: null,
    isFilterable: true,
    isPublic: true,
    sortOrder: 60,
    isActive: true,
    options: [],
  },
  {
    id: "attr-occasion",
    code: "occasion",
    label: "Occasion",
    description: null,
    attributeGroup: "characteristics",
    dataType: "multi_select",
    unitOptions: [],
    defaultUnit: null,
    validationRules: {},
    pricingOverlapKey: null,
    isFilterable: true,
    isPublic: true,
    sortOrder: 70,
    isActive: true,
    options: [
      { id: "opt-bridal", attributeId: "attr-occasion", value: "Bridal", label: "Bridal & Wedding", sortOrder: 1, isActive: true },
      { id: "opt-festive", attributeId: "attr-occasion", value: "Festive", label: "Festive & Traditional", sortOrder: 2, isActive: true },
      { id: "opt-daily", attributeId: "attr-occasion", value: "Daily Wear", label: "Daily Wear", sortOrder: 3, isActive: true },
    ],
  },
  {
    id: "attr-assay-date",
    code: "assay_certificate_date",
    label: "Assay Certificate Date",
    description: null,
    attributeGroup: "characteristics",
    dataType: "date",
    unitOptions: [],
    defaultUnit: null,
    validationRules: {},
    pricingOverlapKey: null,
    isFilterable: false,
    isPublic: true,
    sortOrder: 80,
    isActive: true,
    options: [],
  },
];

const BINDINGS: CategoryAttributeBindingDTO[] = [
  { id: "b1", categoryId: "cat-necklaces", attributeId: "attr-metal", isRequired: true, inheritToChildren: true, displayOrder: 10, isActive: true },
  { id: "b2", categoryId: "cat-necklaces", attributeId: "attr-purity", isRequired: false, inheritToChildren: true, displayOrder: 20, isActive: true },
  { id: "b3", categoryId: "cat-necklaces", attributeId: "attr-huid", isRequired: false, inheritToChildren: false, displayOrder: 30, isActive: true },
  { id: "b4", categoryId: "sub-gold-necklaces", attributeId: "attr-purity", isRequired: true, inheritToChildren: true, displayOrder: 20, isActive: true },
  { id: "b5", categoryId: "pt-kolhapuri-saaj", attributeId: "attr-occasion", isRequired: false, inheritToChildren: true, displayOrder: 70, isActive: true },
  { id: "b6", categoryId: "pt-kolhapuri-saaj", attributeId: "attr-stone-wt", isRequired: false, inheritToChildren: true, displayOrder: 40, isActive: true },
  { id: "b7", categoryId: "pt-kolhapuri-saaj", attributeId: "attr-assay-date", isRequired: false, inheritToChildren: true, displayOrder: 80, isActive: true },
  { id: "b8", categoryId: "pt-kolhapuri-saaj", attributeId: "attr-resizable", isRequired: false, inheritToChildren: true, displayOrder: 60, isActive: true },
  // Fashion Jewellery binds metal_type required, inherits purity as disabled via override below
  { id: "b9", categoryId: "cat-fashion", attributeId: "attr-metal", isRequired: false, inheritToChildren: true, displayOrder: 10, isActive: true },
  { id: "b10", categoryId: "cat-fashion", attributeId: "attr-purity", isRequired: true, inheritToChildren: true, displayOrder: 20, isActive: true },
  { id: "b11", categoryId: "pt-fashion-statement", attributeId: "attr-purity", isRequired: false, inheritToChildren: true, displayOrder: 20, isActive: false },
];

describe("Module 05A: Hierarchical Taxonomy & Tree Operations", () => {
  it("builds a clean 3-level taxonomy tree and resolves displayPath & descendants", () => {
    const activeTree = buildTaxonomyTree(NODES, { includeInactive: false });
    expect(activeTree.nodes.some((n) => n.id === "sub-inactive")).toBe(false);

    const neckRoot = activeTree.roots.find((r) => r.id === "cat-necklaces");
    expect(neckRoot).toBeDefined();
    expect(neckRoot!.subcategories).toHaveLength(1);
    expect(neckRoot!.subcategories[0].productTypes).toHaveLength(1);
    expect(neckRoot!.subcategories[0].productTypes[0].name).toBe("Kolhapuri Saaj");

    const nodeMap = indexTaxonomyNodes(NODES);
    const resolved = resolveProductTaxonomy("pt-kolhapuri-saaj", nodeMap);
    expect(resolved.category?.slug).toBe("necklaces");
    expect(resolved.subcategory?.slug).toBe("gold-necklaces");
    expect(resolved.productType?.slug).toBe("kolhapuri-saaj");
    expect(resolved.displayPath).toBe("Necklaces › Gold Necklaces › Kolhapuri Saaj");

    const descActive = getDescendantCategoryIds("cat-necklaces", NODES, {
      includeSelf: true,
      activeOnly: true,
    });
    expect(descActive).toEqual(["cat-necklaces", "sub-gold-necklaces", "pt-kolhapuri-saaj"]);
  });

  it("detects direct and multi-hop circular parent loops cleanly", () => {
    const nodeMap = indexTaxonomyNodes(NODES);
    expect(wouldCreateCategoryCycle("cat-necklaces", "cat-necklaces", nodeMap)).toBe(true);
    expect(wouldCreateCategoryCycle("cat-necklaces", "sub-gold-necklaces", nodeMap)).toBe(true);
    expect(wouldCreateCategoryCycle("cat-necklaces", "pt-kolhapuri-saaj", nodeMap)).toBe(true);
    expect(wouldCreateCategoryCycle("sub-gold-necklaces", "cat-fashion", nodeMap)).toBe(false);
    expect(wouldCreateCategoryCycle("cat-necklaces", null, nodeMap)).toBe(false);
  });

  it("validates taxonomy and attribute Zod governance schemas strictly", () => {
    expect(
      categoryCreateSchema.safeParse({
        name: "Solitaire Rings",
        slug: "Invalid Slug!",
        taxonomyLevel: "product_type",
      }).success
    ).toBe(false);

    expect(
      attributeDefinitionCreateSchema.safeParse({
        code: "Bad-Code",
        label: "Test",
        attributeGroup: "physical",
        dataType: "text",
      }).success
    ).toBe(false);

    expect(
      categoryAttributeBindingSchema.safeParse({
        categoryId: "not-a-uuid",
        attributeId: "also-bad",
      }).success
    ).toBe(false);
  });
});

describe("Module 05A: Multi-Level Attribute Inheritance & Typed Validation", () => {
  const nodeMap = indexTaxonomyNodes(NODES);
  const attrMap = new Map(ATTRS.map((a) => [a.id, a]));

  it("inherits ancestor rules with inheritToChildren=true, excludes non-inherited bindings, and supports child overrides", () => {
    const effRoot = resolveEffectiveAttributesForNode("cat-necklaces", nodeMap, BINDINGS, attrMap);
    expect(effRoot.map((e) => e.attribute.code)).toEqual(["metal_type", "purity", "huid"]);
    expect(effRoot.find((e) => e.attribute.code === "purity")?.isRequired).toBe(false);

    const effLeaf = resolveEffectiveAttributesForNode("pt-kolhapuri-saaj", nodeMap, BINDINGS, attrMap);
    // 'huid' has inheritToChildren=false on root so should NOT cascade to leaf
    expect(effLeaf.some((e) => e.attribute.code === "huid")).toBe(false);
    // 'metal_type' inherited as required; 'purity' overridden to required at Gold Necklaces level
    const metal = effLeaf.find((e) => e.attribute.code === "metal_type")!;
    const purity = effLeaf.find((e) => e.attribute.code === "purity")!;
    expect(metal.inherited).toBe(true);
    expect(metal.isRequired).toBe(true);
    expect(purity.inherited).toBe(true);
    expect(purity.sourceCategoryName).toBe("Gold Necklaces");
    expect(purity.isRequired).toBe(true);

    // Child override setting binding isActive=false suppresses inherited attribute cleanly
    const effFashionLeaf = resolveEffectiveAttributesForNode(
      "pt-fashion-statement",
      nodeMap,
      BINDINGS,
      attrMap
    );
    expect(effFashionLeaf.map((e) => e.attribute.code)).toEqual(["metal_type"]);
  });

  it("validates all 7 data types, units, regex/bounds, required enforcement, and synonym resolution", () => {
    const effLeaf = resolveEffectiveAttributesForNode("pt-kolhapuri-saaj", nodeMap, BINDINGS, attrMap);

    // Missing required attributes fails cleanly
    const missingRes = validateProductAttributes({
      categoryId: "pt-kolhapuri-saaj",
      effectiveAttributes: effLeaf,
      allDefinitions: ATTRS,
      existingValues: [],
      submittedAttributeValues: { stone_weight: null },
      enforceRequired: true,
    });
    expect(missingRes.valid).toBe(false);
    expect(missingRes.issues.some((i) => i.code === "REQUIRED_ATTRIBUTE_MISSING")).toBe(true);

    // Invalid option, unsupported measurement unit, bad date, bad boolean
    const invalidTypedRes = validateProductAttributes({
      categoryId: "pt-kolhapuri-saaj",
      effectiveAttributes: effLeaf,
      allDefinitions: ATTRS,
      existingValues: [],
      submittedAttributeValues: {
        metal_type: "plastic",
        purity: "916",
        stone_weight: { value: 2.5, unit: "liters" },
        is_resizable: "maybe",
        assay_certificate_date: "2026-02-30",
        occasion: ["Bridal", "Spacewalk"],
      },
      enforceRequired: true,
    });
    expect(invalidTypedRes.valid).toBe(false);
    const codes = invalidTypedRes.issues.map((i) => i.code);
    expect(codes).toContain("INVALID_OPTION");
    expect(codes).toContain("INVALID_UNIT");
    expect(codes).toContain("INVALID_BOOLEAN");
    expect(codes).toContain("INVALID_DATE");

    // Valid values across types + synonyms + blank optional acceptance
    const validRes = validateProductAttributes({
      categoryId: "pt-kolhapuri-saaj",
      effectiveAttributes: effLeaf,
      allDefinitions: ATTRS,
      existingValues: [],
      submittedAttributeValues: {
        metal_type: "Yellow Gold",
        purity: "916",
        stone_weight: { value: 1.75, unit: "ct" },
        is_resizable: false,
        occasion: ["Bridal", "Festive"],
        assay_certificate_date: "2026-10-15",
      },
      enforceRequired: true,
    });
    expect(validRes.valid).toBe(true);
    expect(validRes.upserts.find((u) => u.code === "metal_type")?.valueText).toBe("gold");
    expect(validRes.upserts.find((u) => u.code === "purity")?.valueText).toBe("22K");
    expect(validRes.upserts.find((u) => u.code === "stone_weight")?.valueUnit).toBe("ct");
    expect(validRes.upserts.find((u) => u.code === "is_resizable")?.valueBoolean).toBe(false);
    expect(validRes.upserts.find((u) => u.code === "occasion")?.valueJson).toEqual(["Bridal", "Festive"]);
    expect(validRes.derivedLegacyJson.purity).toBe("22K");
    expect(validRes.derivedLegacyJson.metalType).toBe("Gold");
  });

  it("enforces number min/max/integerOnly and text regex rules", () => {
    const effRingAttrs = [
      {
        attribute: ATTRS.find((a) => a.code === "ring_size")!,
        isRequired: false,
        displayOrder: 10,
        sourceCategoryId: "cat-necklaces",
        sourceCategoryName: "Necklaces",
        inherited: false,
      },
      {
        attribute: ATTRS.find((a) => a.code === "huid")!,
        isRequired: false,
        displayOrder: 20,
        sourceCategoryId: "cat-necklaces",
        sourceCategoryName: "Necklaces",
        inherited: false,
      },
    ];

    const bad = validateProductAttributes({
      categoryId: "cat-necklaces",
      effectiveAttributes: effRingAttrs,
      allDefinitions: ATTRS,
      existingValues: [],
      submittedAttributeValues: {
        ring_size: 14.5,
        huid: "ABC",
      },
      enforceRequired: false,
    });
    expect(bad.valid).toBe(false);
    expect(bad.issues.map((i) => i.code)).toEqual(["INTEGER_REQUIRED", "INVALID_PATTERN"]);

    const good = validateProductAttributes({
      categoryId: "cat-necklaces",
      effectiveAttributes: effRingAttrs,
      allDefinitions: ATTRS,
      existingValues: [],
      submittedAttributeValues: {
        ring_size: 14,
        huid: "a9b2k7",
      },
      enforceRequired: false,
    });
    expect(good.valid).toBe(true);
    expect(good.upserts.find((u) => u.code === "huid")?.valueText).toBe("A9B2K7");
  });

  it("preserves legacy attributes non-destructively across category switches and respects inactive historical tolerance", () => {
    const existingRingRows = [
      {
        attributeId: "attr-ring-size",
        code: "ring_size",
        valueText: null,
        valueNumber: 16,
        valueBoolean: null,
        valueJson: null,
        valueUnit: null,
        valueDate: null,
      },
      {
        attributeId: "attr-metal",
        code: "metal_type",
        valueText: "old_platinum",
        valueNumber: null,
        valueBoolean: null,
        valueJson: null,
        valueUnit: null,
        valueDate: null,
      },
      {
        attributeId: "attr-purity",
        code: "purity",
        valueText: "18K",
        valueNumber: null,
        valueBoolean: null,
        valueJson: null,
        valueUnit: null,
        valueDate: null,
      },
    ];

    const effLeaf = resolveEffectiveAttributesForNode("pt-kolhapuri-saaj", nodeMap, BINDINGS, attrMap);

    // Rejects selecting inactive option on brand-new product
    const newSelectInactive = validateProductAttributes({
      categoryId: "pt-kolhapuri-saaj",
      effectiveAttributes: effLeaf,
      allDefinitions: ATTRS,
      existingValues: [],
      submittedAttributeValues: { metal_type: "old_platinum", purity: "18K" },
      enforceRequired: true,
      tolerantOfUnchangedInactive: false,
    });
    expect(newSelectInactive.valid).toBe(false);
    expect(newSelectInactive.issues[0].code).toBe("INACTIVE_OPTION");

    // Switching category tolerates existing inactive option AND does not delete ring_size unless requested
    const switched = validateProductAttributes({
      categoryId: "pt-kolhapuri-saaj",
      effectiveAttributes: effLeaf,
      allDefinitions: ATTRS,
      existingValues: existingRingRows,
      submittedAttributeValues: { metal_type: "old_platinum", purity: "18K" },
      enforceRequired: true,
      tolerantOfUnchangedInactive: true,
    });
    expect(switched.valid).toBe(true);
    expect(switched.deleteAttributeIds).not.toContain("attr-ring-size");

    // Serialization surfaces ring_size cleanly in legacyIncompatibleAttributes without losing its value
    const serialized = serializeProductAttributeRows({
      rows: [
        {
          attributeId: "attr-ring-size",
          valueText: null,
          valueNumber: 16,
          valueBoolean: null,
          valueJson: null,
          valueUnit: null,
          valueDate: null,
          attribute: ATTRS.find((a) => a.id === "attr-ring-size")!,
        },
        {
          attributeId: "attr-purity",
          valueText: "18K",
          valueNumber: null,
          valueBoolean: null,
          valueJson: null,
          valueUnit: null,
          valueDate: null,
          attribute: ATTRS.find((a) => a.id === "attr-purity")!,
        },
      ],
      effectiveAttributes: effLeaf,
    });
    expect(serialized.typedAttributes.map((t) => t.code)).toEqual(["purity"]);
    expect(serialized.legacyIncompatibleAttributes.map((l) => l.code)).toEqual(["ring_size"]);
    expect(serialized.legacyIncompatibleAttributes[0].displayValue).toBe("16");

    // Explicit removal via removeLegacyAttributeIds deletes only what was opted in
    const explicitDelete = validateProductAttributes({
      categoryId: "pt-kolhapuri-saaj",
      effectiveAttributes: effLeaf,
      allDefinitions: ATTRS,
      existingValues: existingRingRows,
      submittedAttributeValues: {},
      removeLegacyAttributeIds: ["attr-ring-size"],
      enforceRequired: true,
      tolerantOfUnchangedInactive: true,
    });
    expect(explicitDelete.valid).toBe(true);
    expect(explicitDelete.deleteAttributeIds).toContain("attr-ring-size");
  });

  it("compares descriptive attributes against Pricing Engine read-only without mutating pricing objects", () => {
    const pricingProfile = Object.freeze({
      metalType: "gold",
      purityCode: "916",
      metalFinishNote: "Temple Antique",
      netMetalWeight: "24.500",
    });

    const hints = compareAttributesWithPricingProfile(
      [
        {
          attributeId: "attr-metal",
          code: "metal_type",
          label: "Metal Type",
          attributeGroup: "material_metal",
          dataType: "single_select",
          value: "gold",
          unit: null,
          displayValue: "Gold",
          isRequiredInCategory: true,
          isCompatibleWithCategory: true,
          isActiveDefinition: true,
          pricingOverlapKey: "metal_type",
        },
        {
          attributeId: "attr-purity",
          code: "purity",
          label: "Purity",
          attributeGroup: "material_metal",
          dataType: "single_select",
          value: "18K",
          unit: null,
          displayValue: "18K (750)",
          isRequiredInCategory: true,
          isCompatibleWithCategory: true,
          isActiveDefinition: true,
          pricingOverlapKey: "purity_code",
        },
      ],
      { netWeight: 20.0, grossWeight: 22.0 },
      pricingProfile
    );

    const metalHint = hints.find((h) => h.pricingOverlapKey === "metal_type")!;
    const purityHint = hints.find((h) => h.pricingOverlapKey === "purity_code")!;
    const weightHint = hints.find((h) => h.pricingOverlapKey === "net_metal_weight")!;

    expect(metalHint.matches).toBe(true);
    expect(purityHint.matches).toBe(false);
    expect(purityHint.pricingEngineValue).toBe("916");
    expect(weightHint.matches).toBe(false);
    expect(pricingProfile.purityCode).toBe("916");
  });
});
