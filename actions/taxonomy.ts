"use server";

import "server-only";
import { db } from "@/lib/db";
import { assertAuthenticatedUser, assertOperationPermission } from "@/lib/auth/action-auth";
import { validateAdminAccess } from "@/lib/auth/guards";
import { getCurrentSession, type AppSession } from "@/lib/auth/session";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors/app-error";
import { mapDatabaseError } from "@/lib/errors/db-error-mapper";
import { ActionResponse, errorResponse, successResponse } from "@/lib/types/action-response";
import { logger } from "@/lib/logger";
import { Prisma } from "@prisma/client";
import {
  attributeDefinitionCreateSchema,
  attributeDefinitionUpdateSchema,
  attributeOptionInputSchema,
  categoryAttributeBindingSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
} from "@/lib/taxonomy/schemas";
import {
  loadPublicTaxonomyTreeWithCounts,
  loadTaxonomyCatalog,
  mapDbCategoryToNode,
  serializeProductTaxonomyData,
} from "@/lib/taxonomy/server";
import {
  buildTaxonomyTree,
  resolveEffectiveAttributesForNode,
  resolveProductTaxonomy,
  wouldCreateCategoryCycle,
} from "@/lib/taxonomy/tree";
import type {
  AttributeDefinitionDTO,
  CategoryAttributeBindingDTO,
  EffectiveCategoryAttributeDTO,
  ProductTaxonomyDTO,
  SerializedProductAttributeValue,
  TaxonomyLevel,
  TaxonomyNodeDTO,
  TaxonomyTreeDTO,
} from "@/lib/taxonomy/types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assertAdminCatalogueAuthority(): Promise<AppSession> {
  const session = await assertAuthenticatedUser();
  const decision = validateAdminAccess(session);
  if (!decision.allowed) {
    throw new ForbiddenError("Platform administrator authority is required to manage global taxonomy.");
  }

  if (
    session.platformRoles.includes("super_admin") ||
    session.platformRoles.includes("platform.admin")
  ) {
    return session;
  }

  const grant = await db.platformRolePermission.findFirst({
    where: {
      roleCode: { in: session.platformRoles },
      permission: { code: "catalogue.manage" },
    },
    select: { id: true },
  });

  if (grant) {
    return session;
  }

  throw new ForbiddenError(
    "Managing global categories and product attributes requires 'catalogue.manage' platform authority."
  );
}

/**
 * Loads the active hierarchical jewellery taxonomy (Category -> Subcategory -> Product Type).
 * Admins may optionally request inactive categories (`includeInactive: true`).
 */
export async function getTaxonomyTreeAction(options?: {
  includeInactive?: boolean;
}): Promise<ActionResponse<TaxonomyTreeDTO>> {
  try {
    let allowInactive = false;
    if (options?.includeInactive) {
      const session = await getCurrentSession();
      const decision = validateAdminAccess(session);
      allowInactive = decision.allowed;
    }

    if (!allowInactive) {
      const { tree } = await loadPublicTaxonomyTreeWithCounts(db);
      return successResponse(tree);
    }

    const catalog = await loadTaxonomyCatalog(db, {
      includeInactiveCategories: true,
      includeInactiveAttributes: false,
    });
    const counts = await db.product.groupBy({
      by: ["categoryId"],
      where: { categoryId: { not: null } },
      _count: { _all: true },
    });
    const countMap = new Map(
      counts.filter((c) => c.categoryId).map((c) => [c.categoryId!, c._count._all])
    );

    const enriched = catalog.nodes.map((n) => ({
      ...n,
      directProductCount: countMap.get(n.id) ?? 0,
    }));

    return successResponse(buildTaxonomyTree(enriched, { includeInactive: true }));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    logger.error("Failed to load taxonomy tree", error);
    return errorResponse("QUERY_FAILED", "Failed to load jewellery taxonomy.");
  }
}

export interface CategoryAttributeSchemaResponse {
  categoryId: string;
  taxonomy: ProductTaxonomyDTO;
  effectiveAttributes: EffectiveCategoryAttributeDTO[];
  legacyIncompatibleAttributes: SerializedProductAttributeValue[];
}

/**
 * Resolves effective attribute definitions (inherited + category-specific) for a taxonomy node.
 * When `shopId` + `productId` are supplied, enforces showroom read authorization and also surfaces
 * preserved legacy attributes from prior categories without altering database state.
 */
export async function getCategoryAttributesAction(
  categoryId: string,
  options?: { shopId?: string; productId?: string }
): Promise<ActionResponse<CategoryAttributeSchemaResponse>> {
  try {
    if (!categoryId || !UUID_REGEX.test(categoryId)) {
      throw new ValidationError("A valid taxonomy category identifier is required.");
    }

    const ctx = await loadTaxonomyCatalog(db, {
      includeInactiveCategories: true,
      includeInactiveAttributes: true,
    });

    const targetNode = ctx.nodeMap.get(categoryId);
    if (!targetNode) {
      throw new NotFoundError("Taxonomy category");
    }

    const taxonomy = resolveProductTaxonomy(categoryId, ctx.nodeMap);
    const effectiveAttributes = resolveEffectiveAttributesForNode(
      categoryId,
      ctx.nodeMap,
      ctx.bindings,
      ctx.defMap,
      { includeInactiveDefinitions: false }
    ).map((ea) => ({
      ...ea,
      attribute: {
        ...ea.attribute,
        options: ea.attribute.options.filter((o) => o.isActive),
      },
    }));

    let legacyIncompatibleAttributes: SerializedProductAttributeValue[] = [];
    if (options?.productId && options?.shopId) {
      await assertOperationPermission(options.shopId, "catalogue.read");
      const product = await db.product.findFirst({
        where: { id: options.productId, shopId: options.shopId },
        include: {
          attributeValues: {
            include: {
              attribute: {
                include: {
                  options: { orderBy: [{ sortOrder: "asc" }, { label: "asc" }] },
                },
              },
            },
          },
        },
      });
      if (!product) {
        throw new NotFoundError("Product in authorized showroom");
      }

      const serialized = serializeProductTaxonomyData(
        {
          categoryId,
          netWeight: product.netWeight,
          grossWeight: product.grossWeight,
          attributeValues: product.attributeValues,
        },
        ctx,
        { publicOnly: false }
      );
      legacyIncompatibleAttributes = serialized.legacyIncompatibleAttributes;
    }

    return successResponse({
      categoryId,
      taxonomy,
      effectiveAttributes,
      legacyIncompatibleAttributes,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Lists active, public, filterable attributes and their active option lists for discovery foundations.
 */
export async function listPublicFilterableAttributesAction(): Promise<
  ActionResponse<AttributeDefinitionDTO[]>
> {
  try {
    const ctx = await loadTaxonomyCatalog(db, {
      includeInactiveCategories: false,
      includeInactiveAttributes: false,
    });
    const filterable = ctx.definitions
      .filter((d) => d.isActive && d.isPublic && d.isFilterable)
      .map((d) => ({
        ...d,
        options: d.options.filter((o) => o.isActive),
      }));
    return successResponse(filterable);
  } catch (error) {
    logger.error("Failed to list filterable attributes", error);
    return errorResponse("QUERY_FAILED", "Failed to load attribute filters.");
  }
}

export interface AdminTaxonomyWorkspaceDTO {
  tree: TaxonomyTreeDTO;
  definitions: AttributeDefinitionDTO[];
  bindings: CategoryAttributeBindingDTO[];
  usageByCategoryId: Record<string, { directProducts: number; directChildren: number }>;
}

/**
 * Loads complete taxonomy and attribute governance workspace for authorized Platform Admins.
 */
export async function getAdminTaxonomyWorkspaceAction(): Promise<
  ActionResponse<AdminTaxonomyWorkspaceDTO>
> {
  try {
    await assertAdminCatalogueAuthority();

    const [ctx, prodCounts, childCounts] = await Promise.all([
      loadTaxonomyCatalog(db, {
        includeInactiveCategories: true,
        includeInactiveAttributes: true,
      }),
      db.product.groupBy({
        by: ["categoryId"],
        where: { categoryId: { not: null } },
        _count: { _all: true },
      }),
      db.category.groupBy({
        by: ["parentId"],
        where: { parentId: { not: null } },
        _count: { _all: true },
      }),
    ]);

    const usageByCategoryId: Record<string, { directProducts: number; directChildren: number }> = {};
    for (const node of ctx.nodes) {
      usageByCategoryId[node.id] = { directProducts: 0, directChildren: 0 };
    }
    for (const p of prodCounts) {
      if (p.categoryId && usageByCategoryId[p.categoryId]) {
        usageByCategoryId[p.categoryId].directProducts = p._count._all;
      }
    }
    for (const c of childCounts) {
      if (c.parentId && usageByCategoryId[c.parentId]) {
        usageByCategoryId[c.parentId].directChildren = c._count._all;
      }
    }

    const enrichedNodes = ctx.nodes.map((n) => ({
      ...n,
      directProductCount: usageByCategoryId[n.id]?.directProducts ?? 0,
    }));

    return successResponse({
      tree: buildTaxonomyTree(enrichedNodes, { includeInactive: true }),
      definitions: ctx.definitions,
      bindings: ctx.bindings,
      usageByCategoryId,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Creates a new Category, Subcategory, or Product Type with hierarchy validation & audit logging.
 */
export async function createTaxonomyCategoryAction(
  input: unknown
): Promise<ActionResponse<TaxonomyNodeDTO>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    const parsed = categoryCreateSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Category data validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const data = parsed.data;
    const parentId = data.parentId ?? null;

    if (!parentId && data.taxonomyLevel !== "category") {
      throw new ValidationError("Root taxonomy nodes without a parent must use taxonomyLevel 'category'.");
    }

    if (parentId) {
      const parent = await db.category.findUnique({ where: { id: parentId } });
      if (!parent) {
        throw new NotFoundError("Parent category");
      }
      const expectedChildLevel: Record<string, TaxonomyLevel | null> = {
        category: "subcategory",
        subcategory: "product_type",
        product_type: null,
      };
      const allowedChild = expectedChildLevel[parent.taxonomyLevel];
      if (!allowedChild) {
        throw new ValidationError(
          `Product type '${parent.name}' cannot have child categories (maximum depth is Category -> Subcategory -> Product Type).`
        );
      }
      if (data.taxonomyLevel !== allowedChild) {
        throw new ValidationError(
          `Child under '${parent.name}' (${parent.taxonomyLevel}) must use taxonomyLevel '${allowedChild}'.`
        );
      }
    }

    // Scoped duplicate name check under same parent
    const siblingDuplicate = await db.category.findFirst({
      where: {
        parentId,
        name: { equals: data.name, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (siblingDuplicate) {
      throw new ConflictError(
        `A taxonomy node named '${data.name}' already exists under this parent scope.`
      );
    }

    const slugConflict = await db.category.findUnique({
      where: { slug: data.slug },
      select: { id: true },
    });
    if (slugConflict) {
      throw new ConflictError(`Taxonomy slug '${data.slug}' is already in use.`);
    }

    const created = await db.$transaction(async (tx) => {
      const row = await tx.category.create({
        data: {
          parentId,
          name: data.name,
          slug: data.slug,
          description: data.description ?? null,
          taxonomyLevel: data.taxonomyLevel,
          imageUrl: data.imageUrl || null,
          sortOrder: data.sortOrder,
          isActive: data.isActive,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.category.create",
          entityType: "category",
          entityId: row.id,
          reason: `Created ${row.taxonomyLevel} '${row.name}'`,
          afterState: {
            id: row.id,
            parentId: row.parentId,
            name: row.name,
            slug: row.slug,
            taxonomyLevel: row.taxonomyLevel,
            isActive: row.isActive,
          },
        },
      });

      return row;
    });

    return successResponse(mapDbCategoryToNode(created));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Updates an existing taxonomy node, checking circular ancestry, depth constraints, and scoped name uniqueness.
 */
export async function updateTaxonomyCategoryAction(
  categoryId: string,
  input: unknown
): Promise<ActionResponse<TaxonomyNodeDTO>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    if (!categoryId || !UUID_REGEX.test(categoryId)) {
      throw new ValidationError("Valid category identifier is required.");
    }

    const parsed = categoryUpdateSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Category update validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const data = parsed.data;
    const ctx = await loadTaxonomyCatalog(db, {
      includeInactiveCategories: true,
      includeInactiveAttributes: false,
    });
    const existing = ctx.nodeMap.get(categoryId);
    if (!existing) {
      throw new NotFoundError("Taxonomy category");
    }

    const nextParentId = data.parentId !== undefined ? data.parentId ?? null : existing.parentId;
    const nextLevel = data.taxonomyLevel ?? existing.taxonomyLevel;
    const nextName = data.name ?? existing.name;
    const nextSlug = data.slug ?? existing.slug;

    if (wouldCreateCategoryCycle(categoryId, nextParentId, ctx.nodeMap)) {
      throw new ValidationError("Circular category parent relationship is not allowed.");
    }

    if (!nextParentId && nextLevel !== "category") {
      throw new ValidationError("Root taxonomy nodes without a parent must use taxonomyLevel 'category'.");
    }

    if (nextParentId) {
      const parent = ctx.nodeMap.get(nextParentId);
      if (!parent) {
        throw new NotFoundError("Parent category");
      }
      if (parent.taxonomyLevel === "category" && nextLevel !== "subcategory") {
        throw new ValidationError("Child under root category must have taxonomyLevel 'subcategory'.");
      }
      if (parent.taxonomyLevel === "subcategory" && nextLevel !== "product_type") {
        throw new ValidationError("Child under subcategory must have taxonomyLevel 'product_type'.");
      }
      if (parent.taxonomyLevel === "product_type") {
        throw new ValidationError("Cannot assign parent to a product_type node (max 3 levels).");
      }
    }

    if (nextName.toLowerCase() !== existing.name.toLowerCase() || nextParentId !== existing.parentId) {
      const dup = await db.category.findFirst({
        where: {
          id: { not: categoryId },
          parentId: nextParentId,
          name: { equals: nextName, mode: "insensitive" },
        },
        select: { id: true },
      });
      if (dup) {
        throw new ConflictError(
          `A sibling taxonomy node named '${nextName}' already exists under this parent.`
        );
      }
    }

    if (nextSlug !== existing.slug) {
      const slugDup = await db.category.findFirst({
        where: { id: { not: categoryId }, slug: nextSlug },
        select: { id: true },
      });
      if (slugDup) {
        throw new ConflictError(`Taxonomy slug '${nextSlug}' is already taken.`);
      }
    }

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.category.update({
        where: { id: categoryId },
        data: {
          parentId: nextParentId,
          name: nextName,
          slug: nextSlug,
          taxonomyLevel: nextLevel,
          ...(data.description !== undefined ? { description: data.description ?? null } : {}),
          ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl || null } : {}),
          ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.category.update",
          entityType: "category",
          entityId: row.id,
          reason: `Updated taxonomy node '${row.name}'`,
          beforeState: {
            parentId: existing.parentId,
            name: existing.name,
            slug: existing.slug,
            taxonomyLevel: existing.taxonomyLevel,
            isActive: existing.isActive,
          },
          afterState: {
            parentId: row.parentId,
            name: row.name,
            slug: row.slug,
            taxonomyLevel: row.taxonomyLevel,
            isActive: row.isActive,
          },
        },
      });

      return row;
    });

    return successResponse(mapDbCategoryToNode(updated));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Safely activates or deactivates a taxonomy node (preserving historical product references).
 */
export async function setTaxonomyCategoryStatusAction(
  categoryId: string,
  isActive: boolean,
  reason?: string
): Promise<ActionResponse<TaxonomyNodeDTO>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    if (!categoryId || !UUID_REGEX.test(categoryId)) {
      throw new ValidationError("Valid category identifier is required.");
    }

    const existing = await db.category.findUnique({ where: { id: categoryId } });
    if (!existing) {
      throw new NotFoundError("Taxonomy category");
    }

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.category.update({
        where: { id: categoryId },
        data: { isActive },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.category.status",
          entityType: "category",
          entityId: row.id,
          reason:
            reason?.trim() ||
            `${isActive ? "Activated" : "Deactivated"} taxonomy node '${row.name}'`,
          beforeState: { isActive: existing.isActive },
          afterState: { isActive: row.isActive },
        },
      });

      return row;
    });

    return successResponse(mapDbCategoryToNode(updated));
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Enforces safe delete protection: categories referenced by child nodes or products cannot be
 * deleted and must be deactivated instead. Only unused unreferenced nodes can be deleted.
 */
export async function deleteTaxonomyCategoryAction(
  categoryId: string
): Promise<ActionResponse<{ deletedId: string }>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    if (!categoryId || !UUID_REGEX.test(categoryId)) {
      throw new ValidationError("Valid category identifier is required.");
    }

    const existing = await db.category.findUnique({ where: { id: categoryId } });
    if (!existing) {
      throw new NotFoundError("Taxonomy category");
    }

    const [childCount, productCount] = await Promise.all([
      db.category.count({ where: { parentId: categoryId } }),
      db.product.count({ where: { categoryId } }),
    ]);

    if (childCount > 0 || productCount > 0) {
      throw new ConflictError(
        `Cannot delete '${existing.name}' because ${productCount} product(s) and ${childCount} child taxonomy node(s) reference it. Deactivate the category instead.`
      );
    }

    await db.$transaction(async (tx) => {
      await tx.category.delete({ where: { id: categoryId } });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.category.delete",
          entityType: "category",
          entityId: categoryId,
          reason: `Deleted unused taxonomy node '${existing.name}'`,
          beforeState: {
            id: existing.id,
            name: existing.name,
            slug: existing.slug,
            taxonomyLevel: existing.taxonomyLevel,
          },
        },
      });
    });

    return successResponse({ deletedId: categoryId });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Creates a new typed jewellery attribute definition (and optional initial select options).
 */
export async function createAttributeDefinitionAction(
  input: unknown
): Promise<ActionResponse<AttributeDefinitionDTO>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    const parsed = attributeDefinitionCreateSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Attribute definition validation failed.",
        parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          code: "INVALID_FIELD",
          message: i.message,
        }))
      );
    }

    const data = parsed.data;
    const dup = await db.attributeDefinition.findUnique({
      where: { code: data.code },
      select: { id: true },
    });
    if (dup) {
      throw new ConflictError(`Attribute code '${data.code}' already exists.`);
    }

    if (
      data.dataType === "measurement" &&
      data.defaultUnit &&
      data.unitOptions.length > 0 &&
      !data.unitOptions.includes(data.defaultUnit)
    ) {
      throw new ValidationError("Default measurement unit must be listed in unitOptions.");
    }

    const createdId = await db.$transaction(async (tx) => {
      const def = await tx.attributeDefinition.create({
        data: {
          code: data.code,
          label: data.label,
          description: data.description ?? null,
          attributeGroup: data.attributeGroup,
          dataType: data.dataType,
          unitOptions: data.unitOptions as Prisma.InputJsonValue,
          defaultUnit: data.defaultUnit ?? null,
          validationRules: data.validationRules as Prisma.InputJsonValue,
          pricingOverlapKey: data.pricingOverlapKey ?? null,
          isFilterable: data.isFilterable,
          isPublic: data.isPublic,
          sortOrder: data.sortOrder,
          isActive: data.isActive,
        },
      });

      if (data.initialOptions && data.initialOptions.length > 0) {
        for (const opt of data.initialOptions) {
          await tx.attributeOption.create({
            data: {
              attributeId: def.id,
              value: opt.value,
              label: opt.label,
              sortOrder: opt.sortOrder,
              isActive: opt.isActive,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.attribute.create",
          entityType: "attribute_definition",
          entityId: def.id,
          reason: `Created attribute '${def.code}' (${def.dataType})`,
          afterState: {
            code: def.code,
            label: def.label,
            attributeGroup: def.attributeGroup,
            dataType: def.dataType,
          },
        },
      });

      return def.id;
    });

    const ctx = await loadTaxonomyCatalog(db, {
      includeInactiveCategories: false,
      includeInactiveAttributes: true,
    });
    const dto = ctx.defMap.get(createdId)!;
    return successResponse(dto);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Updates metadata, validation rules, or active state of an attribute definition.
 */
export async function updateAttributeDefinitionAction(
  attributeId: string,
  input: unknown
): Promise<ActionResponse<AttributeDefinitionDTO>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    if (!attributeId || !UUID_REGEX.test(attributeId)) {
      throw new ValidationError("Valid attribute definition ID is required.");
    }

    const parsed = attributeDefinitionUpdateSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError("Attribute update validation failed.");
    }

    const existing = await db.attributeDefinition.findUnique({ where: { id: attributeId } });
    if (!existing) {
      throw new NotFoundError("Attribute definition");
    }

    const data = parsed.data;
    await db.$transaction(async (tx) => {
      await tx.attributeDefinition.update({
        where: { id: attributeId },
        data: {
          ...(data.label !== undefined ? { label: data.label } : {}),
          ...(data.description !== undefined ? { description: data.description ?? null } : {}),
          ...(data.attributeGroup !== undefined ? { attributeGroup: data.attributeGroup } : {}),
          ...(data.unitOptions !== undefined ? { unitOptions: data.unitOptions as Prisma.InputJsonValue } : {}),
          ...(data.defaultUnit !== undefined ? { defaultUnit: data.defaultUnit ?? null } : {}),
          ...(data.validationRules !== undefined ? { validationRules: data.validationRules as Prisma.InputJsonValue } : {}),
          ...(data.pricingOverlapKey !== undefined ? { pricingOverlapKey: data.pricingOverlapKey ?? null } : {}),
          ...(data.isFilterable !== undefined ? { isFilterable: data.isFilterable } : {}),
          ...(data.isPublic !== undefined ? { isPublic: data.isPublic } : {}),
          ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.attribute.update",
          entityType: "attribute_definition",
          entityId: attributeId,
          reason: `Updated attribute definition '${existing.code}'`,
          beforeState: { label: existing.label, isActive: existing.isActive },
          afterState: {
            label: data.label ?? existing.label,
            isActive: data.isActive ?? existing.isActive,
          },
        },
      });
    });

    const ctx = await loadTaxonomyCatalog(db, {
      includeInactiveCategories: false,
      includeInactiveAttributes: true,
    });
    return successResponse(ctx.defMap.get(attributeId)!);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Adds or updates an option value for a single_select / multi_select attribute definition.
 */
export async function upsertAttributeOptionAction(
  attributeId: string,
  input: unknown
): Promise<ActionResponse<AttributeDefinitionDTO>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    if (!attributeId || !UUID_REGEX.test(attributeId)) {
      throw new ValidationError("Valid attribute definition ID is required.");
    }

    const def = await db.attributeDefinition.findUnique({ where: { id: attributeId } });
    if (!def) {
      throw new NotFoundError("Attribute definition");
    }
    if (def.dataType !== "single_select" && def.dataType !== "multi_select") {
      throw new ValidationError("Options can only be configured on single_select or multi_select attributes.");
    }

    const parsed = attributeOptionInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError("Invalid attribute option payload.");
    }

    const data = parsed.data;
    await db.$transaction(async (tx) => {
      await tx.attributeOption.upsert({
        where: {
          attributeId_value: {
            attributeId,
            value: data.value,
          },
        },
        create: {
          attributeId,
          value: data.value,
          label: data.label,
          sortOrder: data.sortOrder,
          isActive: data.isActive,
        },
        update: {
          label: data.label,
          sortOrder: data.sortOrder,
          isActive: data.isActive,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.attribute_option.upsert",
          entityType: "attribute_definition",
          entityId: attributeId,
          reason: `Configured option '${data.value}' (${data.label}) for '${def.code}'`,
          afterState: data,
        },
      });
    });

    const ctx = await loadTaxonomyCatalog(db, {
      includeInactiveCategories: false,
      includeInactiveAttributes: true,
    });
    return successResponse(ctx.defMap.get(attributeId)!);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Toggles active state of an option value without deleting historical product assignments.
 */
export async function setAttributeOptionStatusAction(
  optionId: string,
  isActive: boolean
): Promise<ActionResponse<{ id: string; isActive: boolean }>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    if (!optionId || !UUID_REGEX.test(optionId)) {
      throw new ValidationError("Valid attribute option ID is required.");
    }

    const existing = await db.attributeOption.findUnique({ where: { id: optionId } });
    if (!existing) {
      throw new NotFoundError("Attribute option");
    }

    await db.$transaction(async (tx) => {
      await tx.attributeOption.update({
        where: { id: optionId },
        data: { isActive },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.attribute_option.status",
          entityType: "attribute_option",
          entityId: optionId,
          reason: `${isActive ? "Activated" : "Deactivated"} option '${existing.value}'`,
          beforeState: { isActive: existing.isActive },
          afterState: { isActive },
        },
      });
    });

    return successResponse({ id: optionId, isActive });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Binds or updates an attribute rule on a Category, Subcategory, or Product Type.
 */
export async function upsertCategoryAttributeBindingAction(
  input: unknown
): Promise<ActionResponse<CategoryAttributeBindingDTO>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    const parsed = categoryAttributeBindingSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError("Category-attribute binding validation failed.");
    }

    const data = parsed.data;
    const [cat, attr] = await Promise.all([
      db.category.findUnique({ where: { id: data.categoryId }, select: { id: true, name: true } }),
      db.attributeDefinition.findUnique({ where: { id: data.attributeId }, select: { id: true, code: true } }),
    ]);
    if (!cat) throw new NotFoundError("Taxonomy category");
    if (!attr) throw new NotFoundError("Attribute definition");

    const binding = await db.$transaction(async (tx) => {
      const row = await tx.categoryAttribute.upsert({
        where: {
          categoryId_attributeId: {
            categoryId: data.categoryId,
            attributeId: data.attributeId,
          },
        },
        create: {
          categoryId: data.categoryId,
          attributeId: data.attributeId,
          isRequired: data.isRequired,
          inheritToChildren: data.inheritToChildren,
          displayOrder: data.displayOrder,
          isActive: data.isActive,
        },
        update: {
          isRequired: data.isRequired,
          inheritToChildren: data.inheritToChildren,
          displayOrder: data.displayOrder,
          isActive: data.isActive,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.category_attribute.upsert",
          entityType: "category_attribute",
          entityId: row.id,
          reason: `Bound attribute '${attr.code}' to '${cat.name}' (required=${row.isRequired})`,
          afterState: {
            categoryId: row.categoryId,
            attributeId: row.attributeId,
            isRequired: row.isRequired,
            inheritToChildren: row.inheritToChildren,
            isActive: row.isActive,
          },
        },
      });

      return row;
    });

    return successResponse({
      id: binding.id,
      categoryId: binding.categoryId,
      attributeId: binding.attributeId,
      isRequired: binding.isRequired,
      inheritToChildren: binding.inheritToChildren,
      displayOrder: binding.displayOrder,
      isActive: binding.isActive,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

/**
 * Removes a direct category-to-attribute binding (preserving any product values as legacy/historical data).
 */
export async function removeCategoryAttributeBindingAction(
  bindingId: string
): Promise<ActionResponse<{ deletedId: string }>> {
  try {
    const session = await assertAdminCatalogueAuthority();

    if (!bindingId || !UUID_REGEX.test(bindingId)) {
      throw new ValidationError("Valid binding ID is required.");
    }

    const existing = await db.categoryAttribute.findUnique({ where: { id: bindingId } });
    if (!existing) {
      throw new NotFoundError("Category-attribute binding");
    }

    await db.$transaction(async (tx) => {
      await tx.categoryAttribute.delete({ where: { id: bindingId } });
      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          actorRole: session.platformRoles[0] ?? "moderation_admin",
          action: "taxonomy.category_attribute.delete",
          entityType: "category_attribute",
          entityId: bindingId,
          reason: "Removed category-attribute binding",
          beforeState: {
            categoryId: existing.categoryId,
            attributeId: existing.attributeId,
          },
        },
      });
    });

    return successResponse({ deletedId: bindingId });
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(error.code, error.message, error.issues);
    }
    const mapped = mapDatabaseError(error);
    return errorResponse(mapped.code, mapped.message, mapped.issues);
  }
}

