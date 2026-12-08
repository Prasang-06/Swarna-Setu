"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Info, Layers, Save, Trash2, X } from "lucide-react";
import {
  createProductAction,
  updateProductAction,
  type SerializedCategory,
  type SerializedProduct,
} from "@/actions/catalogue";
import {
  getCategoryAttributesAction,
  getTaxonomyTreeAction,
  type CategoryAttributeSchemaResponse,
} from "@/actions/taxonomy";
import { getProductAttribute } from "@/lib/catalogue/formatters";
import {
  normalizeFulfilmentOption,
  normalizePurchaseMode,
  type ProductFulfilmentOption,
  type ProductPurchaseMode,
} from "@/lib/catalogue/purchasing";
import {
  FASHION_OCCASION_OPTIONS,
  FASHION_STYLE_OPTIONS,
  MATERIAL_DISPLAY_LABELS,
  PRODUCT_MATERIAL_TYPES,
  isFashionCategoryMaterial,
  resolvePricingMetalBucket,
  type ProductMaterialType,
} from "@/lib/catalogue/materials";
import type { ProductMetalType } from "@/lib/pricing/types";
import { SKU_FORMAT_REGEX, normalizeSku } from "@/lib/catalogue/schemas";
import type {
  ProductAvailabilityStatus,
  ProductLifecycleStatus,
  ProductStockMode,
} from "@/lib/inventory/types";
import {
  ATTRIBUTE_GROUP_LABELS,
  ATTRIBUTE_GROUPS,
  type AttributeInputMap,
  type EffectiveCategoryAttributeDTO,
  type PricingOverlapHint,
  type SerializedProductAttributeValue,
  type TaxonomyNodeDTO,
  type TaxonomyTreeDTO,
} from "@/lib/taxonomy/types";

const AVAILABILITY_OPTIONS: Array<{ value: ProductAvailabilityStatus; label: string }> = [
  { value: "available", label: "Available in Showroom" },
  { value: "in_stock", label: "In Stock" },
  { value: "low_stock", label: "Low Stock" },
  { value: "made_to_order", label: "Made to Order" },
  { value: "custom_order", label: "Custom Order" },
  { value: "on_enquiry", label: "Available on Enquiry" },
  { value: "reserved", label: "Reserved" },
  { value: "out_of_stock", label: "Out of Stock" },
  { value: "unavailable", label: "Temporarily Unavailable" },
];

const PRODUCT_STATUS_OPTIONS: Array<{ value: Exclude<ProductLifecycleStatus, "rejected">; label: string }> = [
  { value: "draft", label: "Draft (Private)" },
  { value: "pending_review", label: "Pending Review (Moderation Queue)" },
  { value: "active", label: "Active (Visible when Shop Active)" },
  { value: "inactive", label: "Inactive (Paused from Storefront)" },
  { value: "archived", label: "Archived (Soft-Hidden)" },
];

const STOCK_MODE_OPTIONS: Array<{ value: ProductStockMode; label: string }> = [
  { value: "standard", label: "Tracked Physical Stock (Multi-Branch Ledger)" },
  { value: "made_to_order", label: "Made to Order (Crafted to Specification)" },
  { value: "custom_order", label: "Custom Order" },
  { value: "on_enquiry", label: "Available on Enquiry" },
  { value: "unquantified", label: "Showroom Display (Unquantified)" },
];

interface TypedFormEntry {
  value: string | boolean | string[];
  unit: string;
}

export interface SellerProductModalProps {
  open: boolean;
  activeShopId: string;
  categories: SerializedCategory[];
  initialTaxonomyTree: TaxonomyTreeDTO | null;
  editingProduct: SerializedProduct | null;
  defaultStatus: "draft" | "active";
  canManagePricing?: boolean;
  shopDeliveryEnabled?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
  showToast: (msg: string, tone?: "success" | "error" | "info") => void;
}

function deriveInitialTypedState(
  product: SerializedProduct | null,
  effectiveAttributes: EffectiveCategoryAttributeDTO[]
): Record<string, TypedFormEntry> {
  const result: Record<string, TypedFormEntry> = {};

  for (const ea of effectiveAttributes) {
    const def = ea.attribute;
    const defaultUnit = def.defaultUnit || def.unitOptions[0] || "";
    const existingTyped = product?.typedAttributes?.find((t) => t.attributeId === def.id);

    if (existingTyped) {
      if (def.dataType === "multi_select") {
        result[def.code] = {
          value: Array.isArray(existingTyped.value) ? existingTyped.value.map(String) : [],
          unit: "",
        };
      } else if (def.dataType === "boolean") {
        result[def.code] = {
          value:
            existingTyped.value === true
              ? "true"
              : existingTyped.value === false
              ? "false"
              : "",
          unit: "",
        };
      } else {
        result[def.code] = {
          value:
            existingTyped.value !== null && existingTyped.value !== undefined
              ? String(existingTyped.value)
              : "",
          unit: existingTyped.unit || defaultUnit,
        };
      }
      continue;
    }

    // Legacy JSON fallback for pre-migration items
    const legacyRaw =
      product?.attributes?.[def.code] ??
      (def.code === "metal_type"
        ? product?.attributes?.metalType
        : def.code === "stone_type"
        ? product?.attributes?.stoneDetails
        : undefined);

    if (def.dataType === "multi_select") {
      result[def.code] = {
        value: Array.isArray(legacyRaw)
          ? legacyRaw.map(String)
          : typeof legacyRaw === "string" && legacyRaw.trim()
          ? [legacyRaw.trim()]
          : [],
        unit: "",
      };
    } else if (def.dataType === "boolean") {
      result[def.code] = {
        value: legacyRaw === true ? "true" : legacyRaw === false ? "false" : "",
        unit: "",
      };
    } else if (
      def.dataType === "measurement" &&
      legacyRaw &&
      typeof legacyRaw === "object" &&
      !Array.isArray(legacyRaw)
    ) {
      const obj = legacyRaw as { value?: unknown; unit?: unknown };
      result[def.code] = {
        value: obj.value !== undefined && obj.value !== null ? String(obj.value) : "",
        unit: typeof obj.unit === "string" ? obj.unit : defaultUnit,
      };
    } else {
      result[def.code] = {
        value: typeof legacyRaw === "string" || typeof legacyRaw === "number" ? String(legacyRaw) : "",
        unit: defaultUnit,
      };
    }
  }

  return result;
}

export function SellerProductModal({
  open,
  activeShopId,
  categories,
  initialTaxonomyTree,
  editingProduct,
  defaultStatus,
  canManagePricing = false,
  shopDeliveryEnabled = false,
  onClose,
  onSaved,
  showToast,
}: SellerProductModalProps) {
  const [tree, setTree] = useState<TaxonomyTreeDTO | null>(initialTaxonomyTree);
  const [title, setTitle] = useState("");
  const [sku, setSku] = useState("");
  const [grossWeight, setGrossWeight] = useState("");
  const [netWeight, setNetWeight] = useState("");
  const [status, setStatus] = useState<ProductLifecycleStatus>(defaultStatus);
  const [availabilityStatus, setAvailabilityStatus] =
    useState<ProductAvailabilityStatus>("available");
  const [stockMode, setStockMode] = useState<ProductStockMode>("standard");
  const [purchaseMode, setPurchaseMode] = useState<"" | ProductPurchaseMode>("");
  const [customisationAvailable, setCustomisationAvailable] = useState(false);
  const [fulfilmentOptions, setFulfilmentOptions] =
    useState<ProductFulfilmentOption>("collect_only");
  const [deliveryLeadDays, setDeliveryLeadDays] = useState("");
  const [initialStockQuantity, setInitialStockQuantity] = useState("1");
  const [quickFixedPrice, setQuickFixedPrice] = useState("");
  const [compareAtPrice, setCompareAtPrice] = useState("");
  const [materialType, setMaterialType] = useState<ProductMaterialType>("artificial");
  const [sameDayEligible, setSameDayEligible] = useState(false);
  const [prepTimeMinutes, setPrepTimeMinutes] = useState("90");
  const [lowStockThreshold, setLowStockThreshold] = useState("3");
  const [styleTags, setStyleTags] = useState<string[]>([]);
  const [occasionTags, setOccasionTags] = useState<string[]>([]);
  const [showFineWeightFields, setShowFineWeightFields] = useState(false);
  const [variantsDraft, setVariantsDraft] = useState<
    Array<{
      id?: string;
      sku: string;
      title: string;
      optionName: string;
      optionValue: string;
      priceInr: string;
      stockQuantity: string;
    }>
  >([]);
  const [, setQuickMetalType] = useState<ProductMetalType>("fashion");
  const [description, setDescription] = useState("");

  // 3-Level Taxonomy Selection
  const [rootCategoryId, setRootCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [productTypeId, setProductTypeId] = useState("");

  // Dynamic Attribute Schema + Legacy Preservation State
  const [schemaData, setSchemaData] = useState<CategoryAttributeSchemaResponse | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [typedState, setTypedState] = useState<Record<string, TypedFormEntry>>({});
  const [removeLegacyIds, setRemoveLegacyIds] = useState<string[]>([]);
  const [fieldErrorMsg, setFieldErrorMsg] = useState<string | null>(null);

  // Uncategorized fallback fields (when product is intentionally left uncategorized)
  const [uncatPurity, setUncatPurity] = useState("");
  const [uncatMetalType, setUncatMetalType] = useState("");
  const [uncatHallmark, setUncatHallmark] = useState("");
  const [uncatHuid, setUncatHuid] = useState("");
  const [uncatStoneDetails, setUncatStoneDetails] = useState("");

  const [saving, setSaving] = useState(false);
  const initializedKeyRef = useRef<string | null>(null);

  // Sync or fetch taxonomy tree on modal open
  useEffect(() => {
    if (!open) return;
    if (initialTaxonomyTree) {
      setTree(initialTaxonomyTree);
      return;
    }
    getTaxonomyTreeAction()
      .then((res) => {
        if (res.success) setTree(res.data);
      })
      .catch(() => {});
  }, [open, initialTaxonomyTree]);

  // Initialize modal fields cleanly once per open + target product
  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null;
      setTypedState({});
      setSchemaData(null);
      return;
    }

    const sessionKey = editingProduct?.id ?? "__create__";
    if (initializedKeyRef.current === sessionKey) {
      return;
    }
    initializedKeyRef.current = sessionKey;

    setFieldErrorMsg(null);
    setRemoveLegacyIds([]);
    setTypedState({});
    setSchemaData(null);

    if (editingProduct) {
      setTitle(editingProduct.title);
      setSku(editingProduct.sku ?? "");
      setGrossWeight(editingProduct.grossWeight !== null ? String(editingProduct.grossWeight) : "");
      setNetWeight(editingProduct.netWeight !== null ? String(editingProduct.netWeight) : "");
      setStatus((editingProduct.status as ProductLifecycleStatus) || "draft");
      setAvailabilityStatus(
        (editingProduct.availabilityStatus as ProductAvailabilityStatus) || "available"
      );
      setStockMode((editingProduct.stockMode as ProductStockMode) || "standard");
      const existingMode = normalizePurchaseMode(
        editingProduct.purchaseMode ?? editingProduct.metadata?.purchaseMode
      );
      setPurchaseMode(existingMode ?? "");
      setCustomisationAvailable(
        typeof editingProduct.customisationAvailable === "boolean"
          ? editingProduct.customisationAvailable
          : Boolean(editingProduct.metadata?.customisationAvailable)
      );
      setFulfilmentOptions(normalizeFulfilmentOption(editingProduct.fulfilmentOptions));
      setDeliveryLeadDays(
        editingProduct.deliveryLeadDays !== null && editingProduct.deliveryLeadDays !== undefined
          ? String(editingProduct.deliveryLeadDays)
          : ""
      );
      setInitialStockQuantity("");
      setQuickFixedPrice(
        editingProduct.fixedPriceInr !== null && editingProduct.fixedPriceInr !== undefined
          ? String(editingProduct.fixedPriceInr)
          : editingProduct.pricingSummary?.estimatedTotal
            ? String(editingProduct.pricingSummary.estimatedTotal)
            : ""
      );
      setCompareAtPrice(
        editingProduct.compareAtPrice !== null && editingProduct.compareAtPrice !== undefined
          ? String(editingProduct.compareAtPrice)
          : ""
      );
      const loadedMat = editingProduct.materialType ?? "artificial";
      setMaterialType(loadedMat);
      setQuickMetalType(resolvePricingMetalBucket(loadedMat));
      setSameDayEligible(Boolean(editingProduct.sameDayEligible));
      setPrepTimeMinutes(
        editingProduct.prepTimeMinutes !== null && editingProduct.prepTimeMinutes !== undefined
          ? String(editingProduct.prepTimeMinutes)
          : "90"
      );
      setLowStockThreshold("3");
      setStyleTags(editingProduct.styleTags ?? []);
      setOccasionTags(editingProduct.occasionTags ?? []);
      setShowFineWeightFields(
        !isFashionCategoryMaterial(loadedMat) ||
          editingProduct.grossWeight !== null ||
          editingProduct.netWeight !== null
      );
      setVariantsDraft(
        (editingProduct.variants ?? []).map((v) => ({
          id: v.id,
          sku: v.sku ?? "",
          title: v.title,
          optionName: v.optionName ?? "Size",
          optionValue: v.optionValue,
          priceInr: v.priceInr !== null ? String(v.priceInr) : "",
          stockQuantity: "",
        }))
      );
      setDescription(editingProduct.description ?? "");

      const tax = editingProduct.taxonomy;
      if (tax && tax.assignedCategoryId) {
        setRootCategoryId(tax.category?.id ?? "");
        setSubcategoryId(tax.subcategory?.id ?? "");
        setProductTypeId(tax.productType?.id ?? "");
      } else if (editingProduct.categoryId) {
        setRootCategoryId(editingProduct.categoryId);
        setSubcategoryId("");
        setProductTypeId("");
      } else {
        setRootCategoryId("");
        setSubcategoryId("");
        setProductTypeId("");
      }

      setUncatPurity(getProductAttribute(editingProduct, "purity") ?? "");
      setUncatMetalType(getProductAttribute(editingProduct, "metalType") ?? "");
      setUncatHallmark(getProductAttribute(editingProduct, "hallmark") ?? "");
      setUncatHuid(getProductAttribute(editingProduct, "huid") ?? "");
      setUncatStoneDetails(getProductAttribute(editingProduct, "stoneDetails") ?? "");
    } else {
      setTitle("");
      setSku("");
      setGrossWeight("");
      setNetWeight("");
      setStatus(defaultStatus);
      setAvailabilityStatus("available");
      setStockMode("standard");
      setPurchaseMode("");
      setCustomisationAvailable(false);
      setFulfilmentOptions("collect_only");
      setDeliveryLeadDays("");
      setInitialStockQuantity("5");
      setQuickFixedPrice("");
      setCompareAtPrice("");
      setMaterialType("artificial");
      setSameDayEligible(false);
      setPrepTimeMinutes("90");
      setLowStockThreshold("3");
      setStyleTags([]);
      setOccasionTags([]);
      setShowFineWeightFields(false);
      setVariantsDraft([]);
      setQuickMetalType("fashion");
      setDescription("");

      const defaultRoot =
        tree?.roots[0]?.id ?? categories.find((c) => !c.parentId)?.id ?? categories[0]?.id ?? "";
      setRootCategoryId(defaultRoot);
      setSubcategoryId("");
      setProductTypeId("");
      setUncatPurity("");
      setUncatMetalType("");
      setUncatHallmark("");
      setUncatHuid("");
      setUncatStoneDetails("");
    }
  }, [open, editingProduct, defaultStatus, categories, tree]);

  // If creating a new item and tree loaded asynchronously, select first root if unset
  useEffect(() => {
    if (!open || editingProduct || rootCategoryId || !tree?.roots[0]?.id) return;
    setRootCategoryId(tree.roots[0].id);
  }, [open, editingProduct, rootCategoryId, tree]);

  const effectiveCategoryId = productTypeId || subcategoryId || rootCategoryId || "";

  // Derive active child dropdowns cleanly from tree (with fallback to flat categories list)
  const rootOptions: TaxonomyNodeDTO[] = useMemo(() => {
    if (tree && tree.roots.length > 0) {
      return tree.roots;
    }
    return categories
      .filter((c) => !c.parentId)
      .map((c) => ({
        id: c.id,
        parentId: null,
        name: c.name,
        slug: c.slug,
        description: c.description ?? null,
        taxonomyLevel: c.taxonomyLevel || "category",
        imageUrl: c.imageUrl ?? null,
        sortOrder: c.sortOrder,
        isActive: c.isActive ?? true,
      }));
  }, [tree, categories]);

  const subcategoryOptions = useMemo(() => {
    if (!rootCategoryId || !tree) return [];
    const root = tree.roots.find((r) => r.id === rootCategoryId);
    return root?.subcategories ?? [];
  }, [tree, rootCategoryId]);

  const productTypeOptions = useMemo(() => {
    if (!subcategoryId || !tree) return [];
    const sub = subcategoryOptions.find((s) => s.id === subcategoryId);
    return sub?.productTypes ?? [];
  }, [subcategoryId, subcategoryOptions, tree]);

  // Fetch effective attribute schema + legacy incompatibility preview whenever category selection changes
  useEffect(() => {
    if (!open || !effectiveCategoryId) {
      setSchemaData(null);
      return;
    }
    let cancelled = false;
    setSchemaLoading(true);
    getCategoryAttributesAction(effectiveCategoryId, {
      shopId: activeShopId || undefined,
      productId: editingProduct?.id,
    })
      .then((res) => {
        if (cancelled) return;
        setSchemaLoading(false);
        if (res.success) {
          setSchemaData(res.data);
          setTypedState((prev) => {
            const initialized = deriveInitialTypedState(editingProduct, res.data.effectiveAttributes);
            // Preserve edits the seller already typed during this modal session
            const merged: Record<string, TypedFormEntry> = {};
            for (const ea of res.data.effectiveAttributes) {
              const code = ea.attribute.code;
              const existingInput = prev[code];
              if (
                existingInput &&
                ((typeof existingInput.value === "string" && existingInput.value !== "") ||
                  (Array.isArray(existingInput.value) && existingInput.value.length > 0))
              ) {
                merged[code] = existingInput;
              } else {
                merged[code] = initialized[code];
              }
            }
            return merged;
          });
        } else {
          setSchemaData(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSchemaLoading(false);
          setSchemaData(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, effectiveCategoryId, activeShopId, editingProduct]);

  const groupedEffectiveAttrs = useMemo(() => {
    const attrs = schemaData?.effectiveAttributes ?? [];
    return ATTRIBUTE_GROUPS.map((groupKey) => ({
      groupKey,
      label: ATTRIBUTE_GROUP_LABELS[groupKey],
      items: attrs.filter((ea) => ea.attribute.attributeGroup === groupKey),
    })).filter((g) => g.items.length > 0);
  }, [schemaData]);

  const legacyIncompatibleAttrs: SerializedProductAttributeValue[] = useMemo(() => {
    if (schemaData && editingProduct) {
      return schemaData.legacyIncompatibleAttributes;
    }
    return editingProduct?.legacyIncompatibleAttributes ?? [];
  }, [schemaData, editingProduct]);

  const mismatchedPricingHints: PricingOverlapHint[] = useMemo(() => {
    if (!editingProduct?.pricingOverlapHints) return [];
    return editingProduct.pricingOverlapHints.filter((h) => !h.matches);
  }, [editingProduct]);

  if (!open) return null;

  function setTypedValue(code: string, value: string | boolean | string[], unit?: string) {
    setTypedState((prev) => ({
      ...prev,
      [code]: {
        value,
        unit: unit ?? prev[code]?.unit ?? "",
      },
    }));
  }

  function toggleMultiSelectOption(code: string, optionVal: string) {
    setTypedState((prev) => {
      const curr = prev[code]?.value;
      const arr = Array.isArray(curr) ? [...curr] : [];
      const idx = arr.indexOf(optionVal);
      if (idx >= 0) {
        arr.splice(idx, 1);
      } else {
        arr.push(optionVal);
      }
      return {
        ...prev,
        [code]: { value: arr, unit: prev[code]?.unit ?? "" },
      };
    });
  }

  function toggleDiscardLegacyAttr(attributeId: string) {
    setRemoveLegacyIds((prev) =>
      prev.includes(attributeId) ? prev.filter((id) => id !== attributeId) : [...prev, attributeId]
    );
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeShopId) return;
    setFieldErrorMsg(null);

    const grossParsed = grossWeight.trim() ? Number(grossWeight.trim()) : null;
    const netParsed = netWeight.trim() ? Number(netWeight.trim()) : null;

    if (grossParsed !== null && (!Number.isFinite(grossParsed) || grossParsed <= 0)) {
      const msg = "Gross weight must be greater than zero.";
      setFieldErrorMsg(msg);
      showToast(msg, "error");
      return;
    }
    if (netParsed !== null && (!Number.isFinite(netParsed) || netParsed <= 0)) {
      const msg = "Net weight must be greater than zero.";
      setFieldErrorMsg(msg);
      showToast(msg, "error");
      return;
    }
    if (grossParsed !== null && netParsed !== null && netParsed > grossParsed) {
      const msg = "Net weight cannot exceed gross weight.";
      setFieldErrorMsg(msg);
      showToast(msg, "error");
      return;
    }

    const normalizedSkuPreview = normalizeSku(sku);
    if (normalizedSkuPreview && !SKU_FORMAT_REGEX.test(normalizedSkuPreview)) {
      const msg =
        "SKU must be 2-64 characters starting with a letter/digit using only letters, digits, '.', '_', '/', or '-'.";
      setFieldErrorMsg(msg);
      showToast(msg, "error");
      return;
    }

    let payloadAttributeValues: AttributeInputMap | undefined;
    const legacyAttributesBag: Record<string, unknown> = editingProduct ? { ...editingProduct.attributes } : {};

    if (effectiveCategoryId && schemaData) {
      payloadAttributeValues = {};
      for (const ea of schemaData.effectiveAttributes) {
        const def = ea.attribute;
        const entry = typedState[def.code];
        const rawVal = entry?.value;

        if (def.dataType === "multi_select") {
          const arr = Array.isArray(rawVal) ? rawVal : [];
          payloadAttributeValues[def.code] = arr.length > 0 ? arr : null;
        } else if (def.dataType === "boolean") {
          payloadAttributeValues[def.code] =
            rawVal === "true" ? true : rawVal === "false" ? false : null;
        } else if (def.dataType === "number") {
          const s = typeof rawVal === "string" ? rawVal.trim() : "";
          payloadAttributeValues[def.code] = s ? Number(s) : null;
        } else if (def.dataType === "measurement") {
          const s = typeof rawVal === "string" ? rawVal.trim() : "";
          if (s) {
            payloadAttributeValues[def.code] = {
              value: Number(s),
              unit: entry?.unit || def.defaultUnit || def.unitOptions[0] || "",
            };
          } else {
            payloadAttributeValues[def.code] = null;
          }
        } else {
          const s = typeof rawVal === "string" ? rawVal.trim() : "";
          payloadAttributeValues[def.code] = s ? (def.validationRules.uppercase ? s.toUpperCase() : s) : null;
        }
      }
    } else {
      const applyFallback = (k: string, v: string, upper = false) => {
        const c = v.trim();
        if (c) legacyAttributesBag[k] = upper ? c.toUpperCase() : c;
        else delete legacyAttributesBag[k];
      };
      applyFallback("purity", uncatPurity);
      applyFallback("metalType", uncatMetalType);
      applyFallback("hallmark", uncatHallmark);
      applyFallback("huid", uncatHuid, true);
      applyFallback("stoneDetails", uncatStoneDetails);
    }

    const parsedLeadDays = deliveryLeadDays.trim()
      ? Math.max(0, Math.min(90, Math.round(Number(deliveryLeadDays.trim()))))
      : null;
    const parsedInitialStock =
      !editingProduct && stockMode === "standard" && initialStockQuantity.trim() !== ""
        ? Math.max(0, Math.round(Number(initialStockQuantity.trim())))
        : undefined;
    const parsedQuickPrice =
      quickFixedPrice.trim() !== "" ? Number(quickFixedPrice.trim()) : null;
    const parsedCompareAt =
      compareAtPrice.trim() !== "" ? Number(compareAtPrice.trim()) : null;

    if (parsedQuickPrice !== null && (!Number.isFinite(parsedQuickPrice) || parsedQuickPrice <= 0)) {
      const msg = "Fixed selling price must be greater than zero.";
      setFieldErrorMsg(msg);
      showToast(msg, "error");
      return;
    }

    if (parsedCompareAt !== null && (!Number.isFinite(parsedCompareAt) || parsedCompareAt <= 0)) {
      const msg = "Compare-at MRP must be greater than zero.";
      setFieldErrorMsg(msg);
      showToast(msg, "error");
      return;
    }

    if (parsedCompareAt !== null && parsedQuickPrice !== null && parsedCompareAt <= parsedQuickPrice) {
      const msg = "Compare-at MRP must be strictly greater than selling price.";
      setFieldErrorMsg(msg);
      showToast(msg, "error");
      return;
    }

    const parsedPrepMinutes = prepTimeMinutes.trim() !== ""
      ? Math.max(0, Math.min(10080, Math.round(Number(prepTimeMinutes.trim()))))
      : null;
    const parsedLowStock = lowStockThreshold.trim() !== ""
      ? Math.max(0, Math.min(10000, Math.round(Number(lowStockThreshold.trim()))))
      : null;

    const cleanVariants = variantsDraft
      .filter((v) => v.optionValue.trim().length > 0)
      .map((v, idx) => ({
        ...(v.id ? { id: v.id } : {}),
        sku: v.sku.trim() || null,
        title: v.title.trim() || `${v.optionName || "Option"}: ${v.optionValue.trim()}`,
        optionName: v.optionName.trim() || "Option",
        optionValue: v.optionValue.trim(),
        priceInr: v.priceInr.trim() ? Number(v.priceInr.trim()) : null,
        stockQuantity: v.stockQuantity.trim() ? Math.max(0, Math.round(Number(v.stockQuantity.trim()))) : null,
        isDefault: idx === 0,
        isActive: true,
        sortOrder: idx,
      }));

    const payload = {
      title: title.trim(),
      categoryId: effectiveCategoryId || null,
      sku: normalizedSkuPreview,
      grossWeight: grossParsed,
      netWeight: netParsed,
      status,
      availabilityStatus,
      stockMode,
      trackInventory: stockMode === "standard",
      fulfilmentOptions,
      deliveryLeadDays: parsedLeadDays,
      purchaseMode: purchaseMode === "" ? null : purchaseMode,
      customisationAvailable,
      materialType,
      fixedPriceInr: parsedQuickPrice,
      compareAtPrice: parsedCompareAt,
      sameDayEligible,
      prepTimeMinutes: parsedPrepMinutes,
      lowStockThreshold: parsedLowStock,
      styleTags,
      occasionTags,
      ...(variantsDraft.length > 0 || (editingProduct?.variants?.length ?? 0) > 0
        ? { variants: cleanVariants }
        : {}),
      ...(parsedInitialStock !== undefined && Number.isFinite(parsedInitialStock)
        ? { initialStockQuantity: parsedInitialStock }
        : {}),
      attributes: legacyAttributesBag,
      ...(payloadAttributeValues ? { attributeValues: payloadAttributeValues } : {}),
      ...(removeLegacyIds.length > 0 ? { removeLegacyAttributeIds: removeLegacyIds } : {}),
      description: description.trim() || undefined,
    };

    setSaving(true);
    const res = editingProduct
      ? await updateProductAction(activeShopId, editingProduct.id, payload)
      : await createProductAction(activeShopId, payload);

    if (!res.success) {
      setSaving(false);
      const detailMsg = res.error.details?.[0]?.message;
      const errMsg = detailMsg || res.error.message || "Could not save product.";
      setFieldErrorMsg(errMsg);
      showToast(errMsg, "error");
      return;
    }

    setSaving(false);
    showToast(
      editingProduct ? `Updated "${res.data.title}".` : `Created "${res.data.title}" in showroom catalogue.`,
      "success"
    );
    onClose();
    await onSaved();
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card"
        style={{ maxWidth: 820, maxHeight: "92vh", overflowY: "auto" }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-modal-title"
      >
        <div className="modal-header">
          <div>
            <div className="hero-eyebrow">{editingProduct ? "Update Listing" : "New Catalogue Item"}</div>
            <h2 id="product-modal-title">
              {editingProduct ? `Edit "${editingProduct.title}"` : "Add Jewellery Piece"}
            </h2>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close modal">
            <X size={17} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {editingProduct?.status === "rejected" && (
            <div
              style={{
                marginBottom: 14,
                padding: "10px 14px",
                borderRadius: "var(--radius)",
                background: "#fef3f2",
                border: "1px solid rgba(180, 35, 24, 0.35)",
                color: "var(--red)",
                fontSize: 12.5,
              }}
            >
              <strong style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
                <AlertTriangle size={14} /> Moderation Feedback / Rejected Notice
              </strong>
              <span>
                {editingProduct.statusReason || "Moderation changes requested before publishing."}{" "}
                Switch status to Draft or Pending Review to resubmit after edits.
              </span>
            </div>
          )}

          {fieldErrorMsg && (
            <div
              style={{
                marginBottom: 14,
                padding: "10px 14px",
                borderRadius: "var(--radius)",
                background: "rgba(180, 35, 24, 0.08)",
                border: "1px solid rgba(180, 35, 24, 0.25)",
                color: "var(--red)",
                fontSize: 12.5,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
              <span>{fieldErrorMsg}</span>
            </div>
          )}

          {/* Core Identity & Weight */}
          <div className="form-grid">
            <div className="form-field form-field--full">
              <label htmlFor="pf-title">Piece Title *</label>
              <input
                id="pf-title"
                required
                minLength={2}
                maxLength={200}
                placeholder="e.g. 22K Handcrafted Maharashtrian Kolhapuri Saaj"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label htmlFor="pf-sku">SKU / Tag Code (Optional)</label>
              <input
                id="pf-sku"
                maxLength={64}
                placeholder="e.g. AUR-NGP-204"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
              />
              {sku.trim() && (
                <small style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2 }}>
                  Normalized per-shop SKU: <code>{normalizeSku(sku) || "—"}</code>
                </small>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="pf-status">Lifecycle Status</label>
              <select
                id="pf-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ProductLifecycleStatus)}
              >
                {editingProduct?.status === "rejected" && (
                  <option value="rejected" disabled>
                    Rejected (Moderation Hold — Move to Draft/Review)
                  </option>
                )}
                {PRODUCT_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="pf-material-type">Jewellery Material Classification *</label>
              <select
                id="pf-material-type"
                value={materialType}
                onChange={(e) => {
                  const nextMat = e.target.value as ProductMaterialType;
                  setMaterialType(nextMat);
                  setQuickMetalType(resolvePricingMetalBucket(nextMat));
                  setShowFineWeightFields(!isFashionCategoryMaterial(nextMat));
                }}
              >
                {PRODUCT_MATERIAL_TYPES.map((m) => (
                  <option key={m} value={m}>
                    {MATERIAL_DISPLAY_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>

            {isFashionCategoryMaterial(materialType) && !showFineWeightFields ? (
              <div className="form-field form-field--full">
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() => setShowFineWeightFields(true)}
                >
                  + Add Optional Gross / Net Weight (grams)
                </button>
              </div>
            ) : (
              <>
                <div className="form-field">
                  <label htmlFor="pf-gross">Gross Weight in grams (Optional for Fashion)</label>
                  <input
                    id="pf-gross"
                    type="number"
                    step="0.001"
                    min="0.001"
                    placeholder="e.g. 24.500"
                    value={grossWeight}
                    onChange={(e) => setGrossWeight(e.target.value)}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="pf-net">Net Weight in grams (Optional for Fashion)</label>
                  <input
                    id="pf-net"
                    type="number"
                    step="0.001"
                    min="0.001"
                    placeholder="e.g. 23.800"
                    value={netWeight}
                    onChange={(e) => setNetWeight(e.target.value)}
                  />
                  {grossWeight && netWeight && Number(netWeight) > Number(grossWeight) && (
                    <small style={{ fontSize: 10.5, color: "var(--red)", marginTop: 2 }}>
                      Net weight cannot exceed gross weight.
                    </small>
                  )}
                </div>
              </>
            )}

            <div className="form-field">
              <label htmlFor="pf-stock-mode">Inventory Tracking Mode</label>
              <select
                id="pf-stock-mode"
                value={stockMode}
                onChange={(e) => {
                  const nextMode = e.target.value as ProductStockMode;
                  setStockMode(nextMode);
                  if (
                    nextMode === "made_to_order" ||
                    nextMode === "custom_order" ||
                    nextMode === "on_enquiry"
                  ) {
                    setAvailabilityStatus(nextMode);
                  } else if (
                    availabilityStatus === "made_to_order" ||
                    availabilityStatus === "custom_order" ||
                    availabilityStatus === "on_enquiry"
                  ) {
                    setAvailabilityStatus("available");
                  }
                }}
              >
                {STOCK_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="pf-availability">Showroom Availability</label>
              <select
                id="pf-availability"
                value={availabilityStatus}
                onChange={(e) => setAvailabilityStatus(e.target.value as ProductAvailabilityStatus)}
              >
                {AVAILABILITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Purchasing & Fulfilment Controls */}
          <div
            style={{
              marginTop: 18,
              padding: "14px 16px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--line)",
              background: "var(--paper-2)",
            }}
          >
            <strong style={{ fontSize: 12.5, display: "block", marginBottom: 10 }}>
              Purchasing Mode &amp; Fulfilment Eligibility
            </strong>
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="pf-purchase-mode">Customer Purchase Method</label>
                <select
                  id="pf-purchase-mode"
                  value={purchaseMode}
                  onChange={(e) =>
                    setPurchaseMode(e.target.value as "" | ProductPurchaseMode)
                  }
                >
                  <option value="">
                    Smart Default (Direct Buy for Ready Non-Gold · Quote for Gold/Custom)
                  </option>
                  <option value="direct_buy">DIRECT_PURCHASE (Buy Now &amp; Add to Cart)</option>
                  <option value="quote_only">QUOTATION_REQUIRED (Enquiry Workflow)</option>
                  <option value="both">Both (Direct Buy &amp; Request Quotation)</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="pf-customisation">Customisation Availability</label>
                <select
                  id="pf-customisation"
                  value={customisationAvailable ? "yes" : "no"}
                  onChange={(e) => setCustomisationAvailable(e.target.value === "yes")}
                >
                  <option value="no">Standard Ready Design (No Customisation)</option>
                  <option value="yes">Customisable (Sizing / Engraving / Bespoke Notes)</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="pf-fulfilment">Fulfilment Eligibility (Shop &amp; Collect / Deliver)</label>
                <select
                  id="pf-fulfilment"
                  value={fulfilmentOptions}
                  onChange={(e) =>
                    setFulfilmentOptions(e.target.value as ProductFulfilmentOption)
                  }
                >
                  <option value="collect_only">Shop &amp; Collect Only (Showroom Pickup)</option>
                  <option value="deliver_only">Shop &amp; Deliver Only (Home Delivery)</option>
                  <option value="both">Both (Showroom Collection &amp; Home Delivery)</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="pf-lead-days">Delivery Prep Lead Days (Optional)</label>
                <input
                  id="pf-lead-days"
                  type="number"
                  min="0"
                  max="90"
                  placeholder="e.g. 2"
                  value={deliveryLeadDays}
                  onChange={(e) => setDeliveryLeadDays(e.target.value)}
                />
              </div>

              {!editingProduct && stockMode === "standard" && (
                <div className="form-field">
                  <label htmlFor="pf-initial-stock">Opening Stock Quantity (Optional)</label>
                  <input
                    id="pf-initial-stock"
                    type="number"
                    min="0"
                    max="100000"
                    placeholder="e.g. 10"
                    value={initialStockQuantity}
                    onChange={(e) => setInitialStockQuantity(e.target.value)}
                  />
                </div>
              )}

              {canManagePricing && (
                <>
                  <div className="form-field">
                    <label htmlFor="pf-quick-price">
                      Fixed Selling Price in ₹ (Direct Purchase)
                    </label>
                    <input
                      id="pf-quick-price"
                      type="number"
                      min="1"
                      step="0.01"
                      placeholder="e.g. 499 (leave blank for Quote/Dynamic)"
                      value={quickFixedPrice}
                      onChange={(e) => setQuickFixedPrice(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="pf-compare-at-price">
                      Compare-at MRP in ₹ (Optional · must exceed price)
                    </label>
                    <input
                      id="pf-compare-at-price"
                      type="number"
                      min="1"
                      step="0.01"
                      placeholder="e.g. 799"
                      value={compareAtPrice}
                      onChange={(e) => setCompareAtPrice(e.target.value)}
                    />
                  </div>
                </>
              )}

              <div className="form-field">
                <label htmlFor="pf-low-stock-threshold">Low-Stock Alert Threshold</label>
                <input
                  id="pf-low-stock-threshold"
                  type="number"
                  min="0"
                  max="10000"
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="pf-same-day-eligible">Same-Day Hyperlocal Delivery</label>
                <select
                  id="pf-same-day-eligible"
                  value={sameDayEligible ? "yes" : "no"}
                  onChange={(e) => setSameDayEligible(e.target.value === "yes")}
                >
                  <option value="no">Standard Fulfilment Only</option>
                  <option value="yes">Eligible for Same-Day Local Delivery (When Shop Configured)</option>
                </select>
              </div>

              {sameDayEligible && (
                <div className="form-field">
                  <label htmlFor="pf-prep-minutes">Order Prep Time (Minutes)</label>
                  <input
                    id="pf-prep-minutes"
                    type="number"
                    min="0"
                    max="10080"
                    value={prepTimeMinutes}
                    onChange={(e) => setPrepTimeMinutes(e.target.value)}
                  />
                </div>
              )}
            </div>

            {/* Fashion Style & Occasion Quick Tags */}
            <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
              <div>
                <span style={{ fontSize: 11.5, fontWeight: 700, display: "block", marginBottom: 6 }}>
                  Style Tags (Fashion &amp; Aesthetic Discovery)
                </span>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {FASHION_STYLE_OPTIONS.map((tag) => {
                    const active = styleTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`button button--sm ${active ? "button--gold" : "button--light"}`}
                        onClick={() =>
                          setStyleTags((prev) =>
                            prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                          )
                        }
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <span style={{ fontSize: 11.5, fontWeight: 700, display: "block", marginBottom: 6 }}>
                  Occasion Tags
                </span>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {FASHION_OCCASION_OPTIONS.map((tag) => {
                    const active = occasionTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`button button--sm ${active ? "button--gold" : "button--light"}`}
                        onClick={() =>
                          setOccasionTags((prev) =>
                            prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                          )
                        }
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Optional Product Variants (Size, Finish, Colour, Price, Stock) */}
            <div
              style={{
                marginTop: 14,
                padding: "12px 14px",
                borderRadius: "var(--radius)",
                border: "1px dashed var(--line)",
                background: "var(--paper)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                <strong style={{ fontSize: 12 }}>Product Variants / SKUs (Optional: Size, Finish, Colour)</strong>
                <button
                  type="button"
                  className="button button--light button--sm"
                  onClick={() =>
                    setVariantsDraft((prev) => [
                      ...prev,
                      {
                        sku: "",
                        title: "",
                        optionName: "Colour / Finish",
                        optionValue: "",
                        priceInr: "",
                        stockQuantity: "",
                      },
                    ])
                  }
                >
                  + Add Variant
                </button>
              </div>
              {variantsDraft.length > 0 && (
                <div style={{ display: "grid", gap: 8 }}>
                  {variantsDraft.map((v, idx) => (
                    <div
                      key={v.id || idx}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr 1fr 110px 90px auto",
                        gap: 6,
                        alignItems: "center",
                      }}
                    >
                      <input
                        placeholder="Option Name (e.g. Size)"
                        value={v.optionName}
                        onChange={(e) =>
                          setVariantsDraft((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, optionName: e.target.value } : row))
                          )
                        }
                      />
                      <input
                        placeholder="Value (e.g. Rose Gold)"
                        value={v.optionValue}
                        onChange={(e) =>
                          setVariantsDraft((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, optionValue: e.target.value } : row))
                          )
                        }
                      />
                      <input
                        placeholder="Variant SKU"
                        value={v.sku}
                        onChange={(e) =>
                          setVariantsDraft((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, sku: e.target.value } : row))
                          )
                        }
                      />
                      <input
                        type="number"
                        placeholder="₹ Price"
                        value={v.priceInr}
                        onChange={(e) =>
                          setVariantsDraft((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, priceInr: e.target.value } : row))
                          )
                        }
                      />
                      <input
                        type="number"
                        placeholder="Stock"
                        value={v.stockQuantity}
                        onChange={(e) =>
                          setVariantsDraft((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, stockQuantity: e.target.value } : row))
                          )
                        }
                      />
                      <button
                        type="button"
                        className="button button--light button--sm"
                        aria-label="Remove variant"
                        onClick={() =>
                          setVariantsDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {fulfilmentOptions !== "collect_only" && !shopDeliveryEnabled && (
              <div className="inline-note" style={{ marginTop: 10, fontSize: 11.5 }}>
                <Info size={13} style={{ display: "inline", marginRight: 5, verticalAlign: "middle" }} />
                Showroom home delivery is currently disabled or unconfigured. Customers will only see Home Delivery once you enable &amp; configure shipping rates in <strong>Orders &amp; Fulfilment &rarr; Configure Home Delivery</strong>.
              </div>
            )}
          </div>

          {/* Cascading 3-Level Jewellery Taxonomy Classification */}
          <div
            style={{
              marginTop: 18,
              padding: "14px 16px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--line)",
              background: "var(--paper-2)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                marginBottom: 10,
              }}
            >
              <strong style={{ fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Layers size={14} color="var(--gold-dark)" /> Hierarchical Jewellery Classification
              </strong>
              {schemaData?.taxonomy.displayPath && (
                <span className="badge badge--gold">{schemaData.taxonomy.displayPath}</span>
              )}
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="pf-cat-root">1. Primary Category</label>
                <select
                  id="pf-cat-root"
                  value={rootCategoryId}
                  onChange={(e) => {
                    setRootCategoryId(e.target.value);
                    setSubcategoryId("");
                    setProductTypeId("");
                  }}
                >
                  <option value="">Uncategorized</option>
                  {rootOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="pf-cat-sub">2. Subcategory (Optional)</label>
                <select
                  id="pf-cat-sub"
                  value={subcategoryId}
                  disabled={!rootCategoryId || subcategoryOptions.length === 0}
                  onChange={(e) => {
                    setSubcategoryId(e.target.value);
                    setProductTypeId("");
                  }}
                >
                  <option value="">
                    {subcategoryOptions.length === 0 ? "No subcategories configured" : "All / Parent Level"}
                  </option>
                  {subcategoryOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field form-field--full">
                <label htmlFor="pf-cat-type">3. Specific Product Type (Optional)</label>
                <select
                  id="pf-cat-type"
                  value={productTypeId}
                  disabled={!subcategoryId || productTypeOptions.length === 0}
                  onChange={(e) => setProductTypeId(e.target.value)}
                >
                  <option value="">
                    {productTypeOptions.length === 0
                      ? "No leaf product types under selection"
                      : "Use Subcategory Level"}
                  </option>
                  {productTypeOptions.map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Non-Destructive Legacy Attribute Preservation Alert */}
          {legacyIncompatibleAttrs.length > 0 && (
            <div
              style={{
                marginTop: 14,
                padding: "12px 14px",
                borderRadius: "var(--radius)",
                background: "#fbf3df",
                border: "1px solid var(--gold)",
                fontSize: 12,
              }}
            >
              <strong style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--gold-dark)" }}>
                <AlertTriangle size={14} /> Preserved Attributes From Previous Category
              </strong>
              <p style={{ margin: "4px 0 8px", color: "var(--ink-secondary)", lineHeight: 1.5 }}>
                The values below belonged to a prior classification and are preserved safely without deletion unless you
                mark them for removal.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {legacyIncompatibleAttrs.map((la) => {
                  const marked = removeLegacyIds.includes(la.attributeId);
                  return (
                    <button
                      key={la.attributeId}
                      type="button"
                      className={`button button--sm ${marked ? "button--danger" : "button--light"}`}
                      onClick={() => toggleDiscardLegacyAttr(la.attributeId)}
                      title={marked ? "Click to keep preserved" : "Click to mark for removal on save"}
                    >
                      <Trash2 size={11} />
                      <span>
                        {la.label}: <strong>{la.displayValue}</strong> ({marked ? "Will Remove" : "Preserved"})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Read-Only Pricing Engine Isolation Hint */}
          {mismatchedPricingHints.length > 0 && (
            <div className="inline-note" style={{ marginTop: 14 }}>
              <Info size={14} style={{ flexShrink: 0, color: "var(--gold-dark)" }} />
              <div>
                <strong>Pricing Profile Advisory (Read-Only):</strong> Descriptive specifications differ from the saved
                Pricing Engine profile (
                {mismatchedPricingHints
                  .map(
                    (h) => `${h.attributeLabel}: "${h.descriptiveValue ?? "—"}" vs Pricing "${h.pricingEngineValue ?? "—"}"`
                  )
                  .join("; ")}
                ). Catalogue attributes never automatically modify gold pricing profiles or quotations.
              </div>
            </div>
          )}

          {/* Dynamic Typed Jewellery Attributes */}
          {effectiveCategoryId ? (
            <div style={{ marginTop: 18 }}>
              {schemaLoading ? (
                <p style={{ fontSize: 12.5, color: "var(--muted)" }}>Loading typed category specifications...</p>
              ) : groupedEffectiveAttrs.length > 0 ? (
                groupedEffectiveAttrs.map((group) => (
                  <div
                    key={group.groupKey}
                    style={{
                      marginBottom: 14,
                      padding: "14px 16px",
                      border: "1px solid var(--line)",
                      borderRadius: "var(--radius)",
                    }}
                  >
                    <h3 style={{ fontSize: 13.5, margin: "0 0 12px", color: "var(--gold-dark)" }}>
                      {group.label}
                    </h3>
                    <div className="form-grid">
                      {group.items.map((ea) => {
                        const def = ea.attribute;
                        const entry = typedState[def.code] ?? {
                          value: def.dataType === "multi_select" ? [] : "",
                          unit: def.defaultUnit || def.unitOptions[0] || "",
                        };
                        const fieldId = `attr-${def.code}`;
                        const activeOpts = def.options.filter((o) => o.isActive);

                        return (
                          <div
                            key={def.id}
                            className={`form-field ${
                              def.dataType === "multi_select" || def.dataType === "text" ? "form-field--full" : ""
                            }`}
                          >
                            <label htmlFor={fieldId} style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <span>
                                {def.label}
                                {ea.isRequired ? " *" : ""}
                              </span>
                              {ea.inherited && (
                                <span style={{ fontSize: 10, color: "var(--muted)", fontWeight: 500 }}>
                                  (from {ea.sourceCategoryName})
                                </span>
                              )}
                            </label>

                            {def.dataType === "single_select" && (() => {
                              const currentVal = typeof entry.value === "string" ? entry.value : "";
                              const historicalOpt =
                                currentVal && !activeOpts.some((o) => o.value === currentVal)
                                  ? def.options.find((o) => o.value === currentVal) ?? {
                                      id: `legacy_${currentVal}`,
                                      value: currentVal,
                                      label: currentVal,
                                    }
                                  : null;
                              return (
                                <select
                                  id={fieldId}
                                  required={ea.isRequired}
                                  value={currentVal}
                                  onChange={(e) => setTypedValue(def.code, e.target.value)}
                                >
                                  <option value="">
                                    {ea.isRequired ? "Select required option..." : "Not specified (Optional)"}
                                  </option>
                                  {historicalOpt && (
                                    <option key={historicalOpt.id} value={historicalOpt.value}>
                                      {historicalOpt.label} (Legacy / Inactive)
                                    </option>
                                  )}
                                  {activeOpts.map((opt) => (
                                    <option key={opt.id} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              );
                            })()}

                            {def.dataType === "multi_select" && (() => {
                              const selectedArr = Array.isArray(entry.value) ? entry.value : [];
                              const legacySelected = selectedArr
                                .filter((val) => !activeOpts.some((o) => o.value === val))
                                .map((val) => ({
                                  id: `legacy_${val}`,
                                  value: val,
                                  label: `${def.options.find((o) => o.value === val)?.label ?? val} (Legacy)`,
                                }));
                              return (
                                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", paddingTop: 4 }}>
                                  {[...activeOpts, ...legacySelected].map((opt) => {
                                    const checked = selectedArr.includes(opt.value);
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        className={`button button--sm ${checked ? "button--gold" : "button--light"}`}
                                        onClick={() => toggleMultiSelectOption(def.code, opt.value)}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            })()}

                            {def.dataType === "measurement" && (
                              <div style={{ display: "flex", gap: 8 }}>
                                <input
                                  id={fieldId}
                                  type="number"
                                  required={ea.isRequired}
                                  step={def.validationRules.integerOnly ? "1" : "any"}
                                  min={def.validationRules.min}
                                  max={def.validationRules.max}
                                  placeholder="Enter value..."
                                  value={typeof entry.value === "string" ? entry.value : ""}
                                  onChange={(e) => setTypedValue(def.code, e.target.value, entry.unit)}
                                  style={{ flex: 1 }}
                                />
                                <select
                                  aria-label={`${def.label} unit`}
                                  value={entry.unit || def.defaultUnit || def.unitOptions[0] || ""}
                                  onChange={(e) => setTypedValue(def.code, entry.value, e.target.value)}
                                  style={{ width: 110 }}
                                >
                                  {def.unitOptions.map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {def.dataType === "boolean" && (
                              <select
                                id={fieldId}
                                required={ea.isRequired}
                                value={typeof entry.value === "string" ? entry.value : ""}
                                onChange={(e) => setTypedValue(def.code, e.target.value)}
                              >
                                <option value="">Not specified (Optional)</option>
                                <option value="true">Yes</option>
                                <option value="false">No</option>
                              </select>
                            )}

                            {def.dataType === "number" && (
                              <input
                                id={fieldId}
                                type="number"
                                required={ea.isRequired}
                                step={def.validationRules.integerOnly ? "1" : "any"}
                                min={def.validationRules.min}
                                max={def.validationRules.max}
                                placeholder="Numeric specification..."
                                value={typeof entry.value === "string" ? entry.value : ""}
                                onChange={(e) => setTypedValue(def.code, e.target.value)}
                              />
                            )}

                            {def.dataType === "date" && (
                              <input
                                id={fieldId}
                                type="date"
                                required={ea.isRequired}
                                value={typeof entry.value === "string" ? entry.value : ""}
                                onChange={(e) => setTypedValue(def.code, e.target.value)}
                              />
                            )}

                            {def.dataType === "text" && (
                              <input
                                id={fieldId}
                                type="text"
                                required={ea.isRequired}
                                minLength={def.validationRules.minLength}
                                maxLength={def.validationRules.maxLength ?? 200}
                                placeholder={def.description || `Enter ${def.label.toLowerCase()}...`}
                                value={typeof entry.value === "string" ? entry.value : ""}
                                onChange={(e) => setTypedValue(def.code, e.target.value)}
                              />
                            )}

                            {def.description && (
                              <small style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2 }}>
                                {def.description}
                              </small>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              ) : (
                <p style={{ fontSize: 12, color: "var(--muted)" }}>
                  No specific attribute bindings configured on this category node.
                </p>
              )}
            </div>
          ) : (
            <div className="form-grid" style={{ marginTop: 16 }}>
              <div className="form-field">
                <label htmlFor="pf-purity">Purity (Optional Attribute)</label>
                <input
                  id="pf-purity"
                  placeholder="e.g. 22K / 18K / 925 Silver"
                  value={uncatPurity}
                  onChange={(e) => setUncatPurity(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="pf-metal">Metal Type (Optional Attribute)</label>
                <input
                  id="pf-metal"
                  placeholder="e.g. Gold / Silver / Platinum"
                  value={uncatMetalType}
                  onChange={(e) => setUncatMetalType(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="pf-hallmark">Hallmark Declaration (Optional)</label>
                <input
                  id="pf-hallmark"
                  placeholder="e.g. BIS 916"
                  value={uncatHallmark}
                  onChange={(e) => setUncatHallmark(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label htmlFor="pf-huid">HUID Code (Optional)</label>
                <input
                  id="pf-huid"
                  maxLength={20}
                  placeholder="e.g. H9A2K4"
                  value={uncatHuid}
                  onChange={(e) => setUncatHuid(e.target.value)}
                />
              </div>

              <div className="form-field form-field--full">
                <label htmlFor="pf-stones">Stone / Diamond Details (Optional)</label>
                <input
                  id="pf-stones"
                  placeholder="e.g. Uncut Polki & Burmese Ruby drops"
                  value={uncatStoneDetails}
                  onChange={(e) => setUncatStoneDetails(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="form-grid" style={{ marginTop: 14 }}>
            <div className="form-field form-field--full">
              <label htmlFor="pf-desc">Description</label>
              <textarea
                id="pf-desc"
                rows={3}
                maxLength={5000}
                placeholder="Describe craftsmanship, clasp/sizing notes, and showroom viewing guidance..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>

          <div className="form-actions">
            <button type="button" className="button button--quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button button--gold" disabled={saving}>
              <Save size={14} /> {saving ? "Saving..." : editingProduct ? "Save Changes" : "Create Item"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
