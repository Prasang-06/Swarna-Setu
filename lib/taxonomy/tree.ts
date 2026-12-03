import type {
  AttributeDefinitionDTO,
  CategoryAttributeBindingDTO,
  EffectiveCategoryAttributeDTO,
  PricingOverlapHint,
  ProductTaxonomyDTO,
  SerializedProductAttributeValue,
  TaxonomyBreadcrumbItem,
  TaxonomyNodeDTO,
  TaxonomyTreeDTO,
  TaxonomyTreeRootNode,
  TaxonomyTreeSubcategoryNode,
} from "./types";

export function sortTaxonomyNodes<T extends Pick<TaxonomyNodeDTO, "sortOrder" | "name">>(
  nodes: T[]
): T[] {
  return [...nodes].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name);
  });
}

export function buildTaxonomyTree(
  nodes: TaxonomyNodeDTO[],
  options: { includeInactive?: boolean } = {}
): TaxonomyTreeDTO {
  const includeInactive = options.includeInactive ?? false;
  const visible = includeInactive ? nodes : nodes.filter((n) => n.isActive);
  const sorted = sortTaxonomyNodes(visible);

  const byParent = new Map<string, TaxonomyNodeDTO[]>();
  const rootsRaw: TaxonomyNodeDTO[] = [];

  for (const node of sorted) {
    if (!node.parentId) {
      if (node.taxonomyLevel === "category") {
        rootsRaw.push(node);
      }
      continue;
    }
    const list = byParent.get(node.parentId) ?? [];
    list.push(node);
    byParent.set(node.parentId, list);
  }

  const roots: TaxonomyTreeRootNode[] = rootsRaw.map((root) => {
    const rawSubs = byParent.get(root.id) ?? [];
    const subcategories: TaxonomyTreeSubcategoryNode[] = rawSubs.map((sub) => ({
      ...sub,
      taxonomyLevel: "subcategory",
      productTypes: sortTaxonomyNodes(byParent.get(sub.id) ?? []),
    }));
    return {
      ...root,
      taxonomyLevel: "category",
      subcategories: sortTaxonomyNodes(subcategories),
    };
  });

  return { nodes: sorted, roots };
}

export function indexTaxonomyNodes(nodes: TaxonomyNodeDTO[]): Map<string, TaxonomyNodeDTO> {
  return new Map(nodes.map((n) => [n.id, n]));
}

export function getAncestorChain(
  categoryId: string | null | undefined,
  nodeMap: Map<string, TaxonomyNodeDTO>
): TaxonomyNodeDTO[] {
  if (!categoryId) return [];
  const chain: TaxonomyNodeDTO[] = [];
  const visited = new Set<string>();
  let cursor: string | null = categoryId;

  while (cursor && !visited.has(cursor) && chain.length < 10) {
    visited.add(cursor);
    const node = nodeMap.get(cursor);
    if (!node) break;
    chain.unshift(node);
    cursor = node.parentId;
  }
  return chain;
}

export function resolveProductTaxonomy(
  categoryId: string | null | undefined,
  nodeMap: Map<string, TaxonomyNodeDTO>
): ProductTaxonomyDTO {
  if (!categoryId) {
    return {
      assignedCategoryId: null,
      category: null,
      subcategory: null,
      productType: null,
      path: [],
      displayPath: "Uncategorized",
      hasInactiveNode: false,
    };
  }

  const chain = getAncestorChain(categoryId, nodeMap);
  const path: TaxonomyBreadcrumbItem[] = chain.map((n) => ({
    id: n.id,
    name: n.name,
    slug: n.slug,
    taxonomyLevel: n.taxonomyLevel,
    isActive: n.isActive,
  }));

  const category = path.find((n) => n.taxonomyLevel === "category") ?? path[0] ?? null;
  const subcategory = path.find((n) => n.taxonomyLevel === "subcategory") ?? null;
  const productType = path.find((n) => n.taxonomyLevel === "product_type") ?? null;

  return {
    assignedCategoryId: categoryId,
    category,
    subcategory,
    productType,
    path,
    displayPath: path.length > 0 ? path.map((p) => p.name).join(" › ") : "Uncategorized",
    hasInactiveNode: path.some((p) => !p.isActive),
  };
}

export function getDescendantCategoryIds(
  rootId: string,
  nodes: TaxonomyNodeDTO[],
  options: { includeSelf?: boolean; activeOnly?: boolean } = {}
): string[] {
  const includeSelf = options.includeSelf ?? true;
  const activeOnly = options.activeOnly ?? false;
  const byParent = new Map<string, TaxonomyNodeDTO[]>();

  for (const n of nodes) {
    if (activeOnly && !n.isActive) continue;
    if (!n.parentId) continue;
    const arr = byParent.get(n.parentId) ?? [];
    arr.push(n);
    byParent.set(n.parentId, arr);
  }

  const result: string[] = [];
  const visited = new Set<string>();
  const queue: string[] = [rootId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);

    if (current !== rootId || includeSelf) {
      result.push(current);
    }

    const children = byParent.get(current) ?? [];
    for (const child of children) {
      queue.push(child.id);
    }
  }

  return result;
}

export function wouldCreateCategoryCycle(
  nodeId: string,
  candidateParentId: string | null,
  nodeMap: Map<string, TaxonomyNodeDTO>
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === nodeId) return true;

  const visited = new Set<string>();
  let cursor: string | null = candidateParentId;
  let steps = 0;

  while (cursor && !visited.has(cursor) && steps < 10) {
    if (cursor === nodeId) return true;
    visited.add(cursor);
    cursor = nodeMap.get(cursor)?.parentId ?? null;
    steps++;
  }
  return false;
}

export function resolveEffectiveAttributesForNode(
  categoryId: string | null | undefined,
  nodeMap: Map<string, TaxonomyNodeDTO>,
  bindings: CategoryAttributeBindingDTO[],
  attrMap: Map<string, AttributeDefinitionDTO>,
  options: { includeInactiveDefinitions?: boolean } = {}
): EffectiveCategoryAttributeDTO[] {
  if (!categoryId) return [];

  const chain = getAncestorChain(categoryId, nodeMap);
  if (chain.length === 0) return [];

  const bindingsByCategory = new Map<string, CategoryAttributeBindingDTO[]>();
  for (const b of bindings) {
    const arr = bindingsByCategory.get(b.categoryId) ?? [];
    arr.push(b);
    bindingsByCategory.set(b.categoryId, arr);
  }

  const merged = new Map<
    string,
    {
      binding: CategoryAttributeBindingDTO;
      sourceCategoryId: string;
      sourceCategoryName: string;
      inherited: boolean;
    }
  >();

  for (const node of chain) {
    const isTargetNode = node.id === categoryId;
    const nodeBindings = bindingsByCategory.get(node.id) ?? [];

    for (const binding of nodeBindings) {
      if (!isTargetNode && !binding.inheritToChildren) continue;

      if (!binding.isActive) {
        // Explicit child override disabling an inherited attribute for this branch
        merged.delete(binding.attributeId);
        continue;
      }

      merged.set(binding.attributeId, {
        binding,
        sourceCategoryId: node.id,
        sourceCategoryName: node.name,
        inherited: !isTargetNode,
      });
    }
  }

  const result: EffectiveCategoryAttributeDTO[] = [];
  for (const entry of merged.values()) {
    const def = attrMap.get(entry.binding.attributeId);
    if (!def) continue;
    if (!options.includeInactiveDefinitions && !def.isActive) continue;

    result.push({
      attribute: def,
      isRequired: entry.binding.isRequired,
      displayOrder: entry.binding.displayOrder,
      sourceCategoryId: entry.sourceCategoryId,
      sourceCategoryName: entry.sourceCategoryName,
      inherited: entry.inherited,
    });
  }

  result.sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
    if (a.attribute.sortOrder !== b.attribute.sortOrder) {
      return a.attribute.sortOrder - b.attribute.sortOrder;
    }
    return a.attribute.label.localeCompare(b.attribute.label);
  });

  return result;
}

export function formatAttributeDisplayValue(
  def: Pick<AttributeDefinitionDTO, "dataType" | "options">,
  value: string | number | boolean | string[] | null,
  unit?: string | null
): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  const optionLabelMap = new Map(def.options.map((o) => [o.value, o.label]));

  if (def.dataType === "boolean") {
    return value ? "Yes" : "No";
  }

  if (def.dataType === "single_select") {
    const str = String(value);
    return optionLabelMap.get(str) ?? str;
  }

  if (def.dataType === "multi_select") {
    const list = Array.isArray(value) ? value : [String(value)];
    if (list.length === 0) return "—";
    return list.map((v) => optionLabelMap.get(v) ?? v).join(", ");
  }

  if (def.dataType === "measurement") {
    const numStr = String(value);
    return unit ? `${numStr} ${unit}` : numStr;
  }

  return String(value);
}

/**
 * Pure read-only comparison between descriptive jewellery attributes and the authoritative
 * ProductPricingProfile. Never mutates pricing profiles or price snapshots.
 */
export function compareAttributesWithPricingProfile(
  typedAttributes: SerializedProductAttributeValue[],
  productWeights: { netWeight: number | null; grossWeight: number | null },
  pricingProfile: {
    metalType: string;
    purityCode: string | null;
    metalFinishNote: string | null;
    netMetalWeight: string | null;
  } | null
): PricingOverlapHint[] {
  if (!pricingProfile) return [];

  const hints: PricingOverlapHint[] = [];
  const byOverlap = new Map(
    typedAttributes
      .filter((a) => a.pricingOverlapKey)
      .map((a) => [a.pricingOverlapKey!, a])
  );

  const metalAttr = byOverlap.get("metal_type");
  if (metalAttr && typeof metalAttr.value === "string") {
    const normalizedAttr = metalAttr.value.toLowerCase();
    const pricingMetal = pricingProfile.metalType.toLowerCase();
    const matches =
      normalizedAttr === pricingMetal ||
      (pricingMetal === "gold" && normalizedAttr.includes("gold"));
    hints.push({
      attributeCode: metalAttr.code,
      pricingOverlapKey: "metal_type",
      attributeLabel: metalAttr.label,
      descriptiveValue: metalAttr.displayValue,
      pricingEngineValue: pricingProfile.metalType,
      matches,
    });
  }

  const purityAttr = byOverlap.get("purity_code");
  if (purityAttr && typeof purityAttr.value === "string") {
    const attrClean = purityAttr.value.toUpperCase();
    const profClean = (pricingProfile.purityCode || "").toUpperCase();
    const purityEquivalentMap: Record<string, string[]> = {
      "916": ["22K", "916"],
      "750": ["18K", "750"],
      "999": ["24K", "999", "999 SILVER"],
      "585": ["14K", "585"],
      "925": ["925", "925 SILVER"],
      "950": ["950", "950 PLATINUM"],
    };
    const matches =
      Boolean(profClean) &&
      (attrClean.includes(profClean) ||
        (purityEquivalentMap[profClean]?.some((alias) => attrClean.includes(alias)) ?? false));
    hints.push({
      attributeCode: purityAttr.code,
      pricingOverlapKey: "purity_code",
      attributeLabel: purityAttr.label,
      descriptiveValue: purityAttr.displayValue,
      pricingEngineValue: pricingProfile.purityCode,
      matches,
    });
  }

  if (productWeights.netWeight !== null && pricingProfile.netMetalWeight !== null) {
    const descNum = Number(productWeights.netWeight);
    const profNum = Number(pricingProfile.netMetalWeight);
    hints.push({
      attributeCode: "netWeight",
      pricingOverlapKey: "net_metal_weight",
      attributeLabel: "Net Weight (Catalogue vs Pricing)",
      descriptiveValue: `${descNum} g`,
      pricingEngineValue: `${profNum} g`,
      matches: Math.abs(descNum - profNum) < 0.005,
    });
  }

  return hints;
}

