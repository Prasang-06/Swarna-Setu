import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { getCatalogueInventoryPolicy } from "@/lib/inventory/policy";
import {
  buildTaxonomyTree,
  compareAttributesWithPricingProfile,
  getAncestorChain,
  getDescendantCategoryIds,
  indexTaxonomyNodes,
  resolveEffectiveAttributesForNode,
  resolveProductTaxonomy,
} from "./tree";
import type {
  AttributeDataType,
  AttributeDefinitionDTO,
  AttributeGroup,
  AttributeOptionDTO,
  AttributeValidationRules,
  CategoryAttributeBindingDTO,
  PricingOverlapHint,
  PricingOverlapKey,
  ProductTaxonomyDTO,
  SerializedProductAttributeValue,
  TaxonomyLevel,
  TaxonomyNodeDTO,
  TaxonomyTreeDTO,
} from "./types";
import {
  serializeProductAttributeRows,
  type ExistingProductAttributeRecord,
  type ValidateProductAttributesResult,
} from "./validator";

export type PrismaTx = typeof db | Prisma.TransactionClient;

export interface TaxonomyCatalogContext {
  nodes: TaxonomyNodeDTO[];
  nodeMap: Map<string, TaxonomyNodeDTO>;
  definitions: AttributeDefinitionDTO[];
  defMap: Map<string, AttributeDefinitionDTO>;
  bindings: CategoryAttributeBindingDTO[];
}

export function mapDbCategoryToNode(
  row: {
    id: string;
    parentId: string | null;
    name: string;
    slug: string;
    description: string | null;
    taxonomyLevel: string;
    imageUrl: string | null;
    sortOrder: number;
    isActive: boolean;
  },
  counts?: { directCount?: number; totalCount?: number }
): TaxonomyNodeDTO {
  return {
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    slug: row.slug,
    description: row.description,
    taxonomyLevel: (row.taxonomyLevel || "category") as TaxonomyLevel,
    imageUrl: row.imageUrl,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    ...(counts?.directCount !== undefined ? { directProductCount: counts.directCount } : {}),
    ...(counts?.totalCount !== undefined ? { productCount: counts.totalCount } : {}),
  };
}

export function mapDbAttributeDefinition(row: {
  id: string;
  code: string;
  label: string;
  description: string | null;
  attributeGroup: string;
  dataType: string;
  unitOptions: unknown;
  defaultUnit: string | null;
  validationRules: unknown;
  pricingOverlapKey: string | null;
  isFilterable: boolean;
  isPublic: boolean;
  sortOrder: number;
  isActive: boolean;
  options: Array<{
    id: string;
    attributeId: string;
    value: string;
    label: string;
    sortOrder: number;
    isActive: boolean;
  }>;
}): AttributeDefinitionDTO {
  const unitOptions = Array.isArray(row.unitOptions)
    ? row.unitOptions.filter((u): u is string => typeof u === "string")
    : [];
  const rules =
    row.validationRules && typeof row.validationRules === "object" && !Array.isArray(row.validationRules)
      ? (row.validationRules as AttributeValidationRules)
      : {};

  const options: AttributeOptionDTO[] = [...row.options]
    .sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.label.localeCompare(b.label)))
    .map((o) => ({
      id: o.id,
      attributeId: o.attributeId,
      value: o.value,
      label: o.label,
      sortOrder: o.sortOrder,
      isActive: o.isActive,
    }));

  return {
    id: row.id,
    code: row.code,
    label: row.label,
    description: row.description,
    attributeGroup: row.attributeGroup as AttributeGroup,
    dataType: row.dataType as AttributeDataType,
    unitOptions,
    defaultUnit: row.defaultUnit,
    validationRules: rules,
    pricingOverlapKey: (row.pricingOverlapKey as PricingOverlapKey | null) ?? null,
    isFilterable: row.isFilterable,
    isPublic: row.isPublic,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    options,
  };
}

export async function loadTaxonomyCatalog(
  client: PrismaTx = db,
  options: { includeInactiveCategories?: boolean; includeInactiveAttributes?: boolean } = {}
): Promise<TaxonomyCatalogContext> {
  const includeInactiveCats = options.includeInactiveCategories ?? true;
  const includeInactiveAttrs = options.includeInactiveAttributes ?? true;

  const [catRows, defRows, bindingRows] = await Promise.all([
    client.category.findMany({
      where: includeInactiveCats ? undefined : { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        parentId: true,
        name: true,
        slug: true,
        description: true,
        taxonomyLevel: true,
        imageUrl: true,
        sortOrder: true,
        isActive: true,
      },
    }),
    client.attributeDefinition.findMany({
      where: includeInactiveAttrs ? undefined : { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
      include: {
        options: {
          orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
        },
      },
    }),
    client.categoryAttribute.findMany({
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        categoryId: true,
        attributeId: true,
        isRequired: true,
        inheritToChildren: true,
        displayOrder: true,
        isActive: true,
      },
    }),
  ]);

  const nodes = catRows.map((c) => mapDbCategoryToNode(c));
  const definitions = defRows.map(mapDbAttributeDefinition);
  const bindings: CategoryAttributeBindingDTO[] = bindingRows.map((b) => ({
    id: b.id,
    categoryId: b.categoryId,
    attributeId: b.attributeId,
    isRequired: b.isRequired,
    inheritToChildren: b.inheritToChildren,
    displayOrder: b.displayOrder,
    isActive: b.isActive,
  }));

  return {
    nodes,
    nodeMap: indexTaxonomyNodes(nodes),
    definitions,
    defMap: new Map(definitions.map((d) => [d.id, d])),
    bindings,
  };
}

export async function loadPublicTaxonomyTreeWithCounts(
  client: PrismaTx = db
): Promise<{ tree: TaxonomyTreeDTO; flatWithCounts: TaxonomyNodeDTO[] }> {
  const policy = await getCatalogueInventoryPolicy(client);

  const [cats, activeProductCounts] = await Promise.all([
    client.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        parentId: true,
        name: true,
        slug: true,
        description: true,
        taxonomyLevel: true,
        imageUrl: true,
        sortOrder: true,
        isActive: true,
      },
    }),
    client.product.groupBy({
      by: ["categoryId"],
      where: {
        status: "active",
        categoryId: { not: null },
        ...(!policy.allowPublicDisplayWhenOutOfStock
          ? { availabilityStatus: { not: "out_of_stock" } }
          : {}),
        shop: {
          sellingStatus: "active",
          verificationStatus: "verified",
        },
      },
      _count: { _all: true },
    }),
  ]);

  const catById = new Map(cats.map((c) => [c.id, c]));
  const hasActiveChain = (id: string): boolean => {
    const visited = new Set<string>();
    let cursor: string | null = id;
    while (cursor) {
      if (visited.has(cursor)) return false;
      visited.add(cursor);
      const node = catById.get(cursor);
      if (!node || !node.isActive) return false;
      cursor = node.parentId;
    }
    return true;
  };

  const validCats = cats.filter((c) => hasActiveChain(c.id));
  const validCatIds = new Set(validCats.map((c) => c.id));

  const directCountMap = new Map<string, number>();
  for (const row of activeProductCounts) {
    if (row.categoryId && validCatIds.has(row.categoryId)) {
      directCountMap.set(row.categoryId, row._count._all);
    }
  }

  const baseNodes = validCats.map((c) =>
    mapDbCategoryToNode(c, { directCount: directCountMap.get(c.id) ?? 0 })
  );

  // Compute rolled-up hierarchical count per taxonomy node (node + all active descendants)
  const flatWithCounts = baseNodes.map((node) => {
    const subIds = getDescendantCategoryIds(node.id, baseNodes, {
      includeSelf: true,
      activeOnly: true,
    });
    const totalCount = subIds.reduce((sum, id) => sum + (directCountMap.get(id) ?? 0), 0);
    return {
      ...node,
      productCount: totalCount,
    };
  });

  const tree = buildTaxonomyTree(flatWithCounts, { includeInactive: false });
  return { tree, flatWithCounts };
}

export async function getProductExistingAttributeRecords(
  client: PrismaTx,
  productId: string
): Promise<ExistingProductAttributeRecord[]> {
  const rows = await client.productAttributeValue.findMany({
    where: { productId },
    include: {
      attribute: {
        select: { code: true },
      },
    },
  });

  return rows.map((r) => ({
    attributeId: r.attributeId,
    code: r.attribute.code,
    valueText: r.valueText,
    valueNumber: r.valueNumber !== null ? Number(r.valueNumber) : null,
    valueBoolean: r.valueBoolean,
    valueJson: r.valueJson,
    valueUnit: r.valueUnit,
    valueDate: r.valueDate ? r.valueDate.toISOString().slice(0, 10) : null,
  }));
}

export async function persistValidatedAttributeValues(
  tx: Prisma.TransactionClient,
  productId: string,
  validation: ValidateProductAttributesResult
): Promise<void> {
  if (validation.deleteAttributeIds.length > 0) {
    await tx.productAttributeValue.deleteMany({
      where: {
        productId,
        attributeId: { in: validation.deleteAttributeIds },
      },
    });
  }

  for (const upsert of validation.upserts) {
    await tx.productAttributeValue.upsert({
      where: {
        productId_attributeId: {
          productId,
          attributeId: upsert.attributeId,
        },
      },
      create: {
        productId,
        attributeId: upsert.attributeId,
        valueText: upsert.valueText,
        valueNumber: upsert.valueNumber,
        valueBoolean: upsert.valueBoolean,
        valueJson: upsert.valueJson as Prisma.InputJsonValue | undefined,
        valueUnit: upsert.valueUnit,
        valueDate: upsert.valueDate,
      },
      update: {
        valueText: upsert.valueText,
        valueNumber: upsert.valueNumber,
        valueBoolean: upsert.valueBoolean,
        valueJson: upsert.valueJson as Prisma.InputJsonValue | undefined,
        valueUnit: upsert.valueUnit,
        valueDate: upsert.valueDate,
      },
    });
  }
}

export function serializeProductTaxonomyData(
  product: {
    categoryId: string | null;
    netWeight: unknown;
    grossWeight: unknown;
    attributeValues?: Array<{
      attributeId: string;
      valueText: string | null;
      valueNumber: unknown;
      valueBoolean: boolean | null;
      valueJson: unknown;
      valueUnit: string | null;
      valueDate: Date | string | null;
      attribute: Parameters<typeof mapDbAttributeDefinition>[0];
    }>;
    pricingProfile?: {
      metalType: string;
      purityCode: string | null;
      metalFinishNote: string | null;
      netMetalWeight: unknown;
    } | null;
  },
  ctx: TaxonomyCatalogContext,
  options: { publicOnly?: boolean; includePricingOverlapHints?: boolean } = {}
): {
  taxonomy: ProductTaxonomyDTO;
  typedAttributes: SerializedProductAttributeValue[];
  legacyIncompatibleAttributes: SerializedProductAttributeValue[];
  pricingOverlapHints?: PricingOverlapHint[];
} {
  const taxonomy = resolveProductTaxonomy(product.categoryId, ctx.nodeMap);
  const effectiveAttributes = resolveEffectiveAttributesForNode(
    product.categoryId,
    ctx.nodeMap,
    ctx.bindings,
    ctx.defMap,
    { includeInactiveDefinitions: true }
  );

  const normalizedRows = (product.attributeValues ?? []).map((r) => ({
    attributeId: r.attributeId,
    valueText: r.valueText,
    valueNumber: r.valueNumber,
    valueBoolean: r.valueBoolean,
    valueJson: r.valueJson,
    valueUnit: r.valueUnit,
    valueDate: r.valueDate,
    attribute: mapDbAttributeDefinition(r.attribute),
  }));

  const { typedAttributes, legacyIncompatibleAttributes } = serializeProductAttributeRows({
    rows: normalizedRows,
    effectiveAttributes,
    publicOnly: options.publicOnly ?? false,
  });

  const pricingOverlapHints =
    options.includePricingOverlapHints && product.pricingProfile
      ? compareAttributesWithPricingProfile(
          typedAttributes,
          {
            netWeight:
              product.netWeight !== null && product.netWeight !== undefined
                ? Number(product.netWeight)
                : null,
            grossWeight:
              product.grossWeight !== null && product.grossWeight !== undefined
                ? Number(product.grossWeight)
                : null,
          },
          {
            metalType: product.pricingProfile.metalType,
            purityCode: product.pricingProfile.purityCode,
            metalFinishNote: product.pricingProfile.metalFinishNote,
            netMetalWeight:
              product.pricingProfile.netMetalWeight !== null &&
              product.pricingProfile.netMetalWeight !== undefined
                ? String(product.pricingProfile.netMetalWeight)
                : null,
          }
        )
      : undefined;

  return {
    taxonomy,
    typedAttributes,
    legacyIncompatibleAttributes,
    ...(pricingOverlapHints !== undefined ? { pricingOverlapHints } : {}),
  };
}

export async function resolveCategoryDescendantIdsBySlug(
  client: PrismaTx,
  slug: string
): Promise<{ matchedCategory: TaxonomyNodeDTO | null; descendantIds: string[] }> {
  const cleanSlug = slug.trim().toLowerCase();
  const rows = await client.category.findMany({
    select: {
      id: true,
      parentId: true,
      name: true,
      slug: true,
      description: true,
      taxonomyLevel: true,
      imageUrl: true,
      sortOrder: true,
      isActive: true,
    },
  });
  const nodes = rows.map((r) => mapDbCategoryToNode(r));
  const matched = nodes.find((n) => n.slug.toLowerCase() === cleanSlug) ?? null;
  if (!matched) {
    return { matchedCategory: null, descendantIds: [] };
  }
  return {
    matchedCategory: matched,
    descendantIds: getDescendantCategoryIds(matched.id, nodes, {
      includeSelf: true,
      activeOnly: false,
    }),
  };
}

export { buildTaxonomyTree, getAncestorChain, resolveEffectiveAttributesForNode };

