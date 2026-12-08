import {
  normalizeSku,
  productCreateSchema,
  resolveStockModeAndTracking,
  validateNormalizedSku,
  validatePhysicalWeights,
  type ProductCreateInput,
  type ProductFulfilmentSchema,
  type ProductPurchaseModeSchema,
} from "./schemas";
import { normalizeFulfilmentOption, normalizePurchaseMode } from "./purchasing";
import { normalizeProductMaterial } from "./materials";
import {
  matchImagesToCatalogueTargets,
  type ImageMatchSummary,
  type IncomingUploadImage,
} from "./image-matching";

export type BulkPricingMode = "manual_fixed" | "dynamic_metal" | "quote_only";

export interface RowValidationError {
  rowIndex: number;
  field: string;
  error: string;
  rawValue?: unknown;
  sku?: string | null;
  title?: string;
}

export interface StagedProductRecord extends ProductCreateInput {
  previewId: string;
  rowIndex: number;
  categoryLabel?: string | null;
  subcategoryLabel?: string | null;
  productTypeLabel?: string | null;
  price?: number | null;
  pricingMode?: BulkPricingMode | null;
  metalClassification?: string | null;
  imageFilenames?: string[];
  matchedImageFilenames?: string[];
  missingImageFilenames?: string[];
}

export interface FailedImportRowRecord {
  rowIndex: number;
  rawRecord: Record<string, string>;
  errors: RowValidationError[];
}

export interface ImportPreviewResult {
  totalRows: number;
  validCount: number;
  errorCount: number;
  isAllValid: boolean;
  duplicateSkuCount: number;
  missingRequiredCount: number;
  invalidPriceWeightCount: number;
  missingImagesCount: number;
  matchedImagesCount: number;
  unmatchedImageFilenames: string[];
  stagedRecords: StagedProductRecord[];
  rowErrors: RowValidationError[];
  failedRows: FailedImportRowRecord[];
}

export interface CatalogueImportOptions {
  forceDraft?: boolean;
  availableImageFilenames?: string[];
}

export const CATALOGUE_IMPORT_TEMPLATE_HEADERS = [
  "SKU",
  "Product Name",
  "Category",
  "Subcategory",
  "Jewellery Material",
  "Purity / Karat",
  "Gross Weight",
  "Net Weight",
  "Stone Type",
  "Description",
  "Price",
  "Pricing Mode",
  "Stock Quantity",
  "Availability",
  "Purchase Mode",
  "Fulfilment Options",
  "Customisation Availability",
  "Product Image Filenames",
  "Status",
] as const;

export const CATALOGUE_IMPORT_TEMPLATE_SAMPLE_ROWS: Array<Array<string | number>> = [
  [
    "DJ001",
    "Royal Kundan Artificial Ring",
    "rings",
    "cocktail-rings",
    "Artificial / Brass Gold-Plated",
    "",
    "",
    "",
    "Kundan",
    "Adjustable festive kundan artificial ring crafted for everyday & wedding wear.",
    1499,
    "manual_fixed",
    25,
    "available",
    "DIRECT_PURCHASE",
    "both",
    "No",
    "DJ001_1.jpg, DJ001_2.jpg",
    "draft",
  ],
  [
    "DJ002",
    "Classic 22K Gold Solitaire Ring",
    "rings",
    "solitaire-ring",
    "Gold",
    "22K",
    6.4,
    6.1,
    "Diamond",
    "BIS 916 hallmarked 22K yellow gold ring configurable for direct buy or showroom quote.",
    "",
    "dynamic_metal",
    4,
    "available",
    "both",
    "collect_only",
    "Yes",
    "DJ002_1.jpg",
    "draft",
  ],
  [
    "DJ003",
    "Custom Bridal Temple Gold Necklace",
    "necklaces",
    "bridal-sets",
    "Gold",
    "22K",
    48.0,
    44.5,
    "Kempu",
    "Made-to-order handcrafted bridal temple necklace tailored to customer length preference.",
    "",
    "quote_only",
    0,
    "made_to_order",
    "QUOTATION_REQUIRED",
    "collect_only",
    "Yes",
    "DJ003_1.jpg",
    "draft",
  ],
];

const NON_GOLD_MATERIAL_REGEX =
  /\b(artificial|fashion|imitation|alloy|brass|copper|oxidised|oxidized|beads|terracotta|plated|gold[- ]plated|rhodium|steel|acrylic|resin)\b/i;

const GOLD_MATERIAL_REGEX =
  /\b(gold|24k|24kt|22k|22kt|18k|18kt|14k|14kt|23k|916|750|585)\b/i;

/**
 * Normalizes header keys into standard schema property names.
 * Accommodates diverse spreadsheet conventions without strict casing demands.
 */
function normalizeHeader(header: string): string {
  const clean = header.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
  switch (clean) {
    case "title":
    case "productname":
    case "name":
    case "itemname":
      return "title";
    case "description":
    case "desc":
    case "productdescription":
      return "description";
    case "sku":
    case "productid":
    case "skuid":
    case "itemcode":
    case "productcode":
      return "sku";
    case "grossweight":
    case "grosswt":
    case "weight":
    case "weightg":
    case "weightgrams":
      return "grossWeight";
    case "netweight":
    case "netwt":
    case "netweightg":
      return "netWeight";
    case "status":
    case "listingstatus":
      return "status";
    case "availability":
    case "availabilitystatus":
      return "availabilityStatus";
    case "stockmode":
    case "inventorymode":
      return "stockMode";
    case "category":
    case "categoryid":
      return "categoryId";
    case "categoryname":
    case "categoryslug":
      return "categoryName";
    case "subcategory":
    case "subcategoryslug":
    case "subcategoryname":
      return "subcategory";
    case "producttype":
    case "producttypeslug":
    case "type":
      return "productType";
    case "purity":
    case "karat":
    case "puritykarat":
    case "kt":
      return "purity";
    case "metal":
    case "metaltype":
    case "jewellerymaterial":
    case "material":
      return "metalType";
    case "metalcolour":
    case "metalcolor":
      return "metalColour";
    case "finish":
      return "finish";
    case "hallmark":
      return "hallmark";
    case "huid":
      return "huid";
    case "stonedetails":
    case "stones":
      return "stoneDetails";
    case "stonetype":
    case "stone":
      return "stoneType";
    case "settingtype":
      return "settingType";
    case "stonecertification":
    case "certification":
      return "stoneCertification";
    case "ringsize":
      return "ringSize";
    case "occasion":
      return "occasion";
    case "designstyle":
    case "style":
      return "designStyle";
    case "gendertarget":
    case "gender":
      return "genderTarget";
    case "price":
    case "sellingprice":
    case "fixedprice":
    case "unitprice":
    case "inrprice":
    case "priceinr":
      return "price";
    case "compareatprice":
    case "mrp":
    case "originalprice":
      return "compareAtPrice";
    case "lowstockthreshold":
    case "lowstock":
    case "minstock":
      return "lowStockThreshold";
    case "samedayeligible":
    case "sameday":
    case "samedaydelivery":
      return "sameDayEligible";
    case "pricingmode":
    case "pricemode":
      return "pricingMode";
    case "stockquantity":
    case "stockqty":
    case "quantity":
    case "openingstock":
    case "qty":
      return "stockQuantity";
    case "purchasemode":
    case "buyingmode":
    case "checkoutmode":
      return "purchaseMode";
    case "fulfilment":
    case "fulfilmentoptions":
    case "fulfillment":
    case "fulfillmentoptions":
    case "deliveryoption":
    case "deliveryoptions":
      return "fulfilmentOptions";
    case "customisation":
    case "customization":
    case "customisable":
    case "customizable":
    case "customisationavailability":
    case "customizationavailability":
    case "customisationavailable":
    case "customizationavailable":
      return "customisationAvailable";
    case "productimagefilenames":
    case "imagefilenames":
    case "images":
    case "imagefiles":
    case "image":
    case "filenames":
      return "imageFilenames";
    default:
      return header.trim();
  }
}

function normalizeBooleanInput(raw: string | undefined): { valid: boolean; value: boolean | null } {
  if (!raw || !raw.trim()) return { valid: true, value: null };
  const clean = raw.trim().toLowerCase();
  if (["yes", "y", "true", "1", "available", "customisable", "customizable"].includes(clean)) {
    return { valid: true, value: true };
  }
  if (["no", "n", "false", "0", "unavailable", "none"].includes(clean)) {
    return { valid: true, value: false };
  }
  return { valid: false, value: null };
}

function normalizePricingModeInput(raw: string | undefined): {
  valid: boolean;
  value: BulkPricingMode | null;
} {
  if (!raw || !raw.trim()) return { valid: true, value: null };
  const clean = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["manual_fixed", "fixed", "fixed_price", "manual"].includes(clean)) {
    return { valid: true, value: "manual_fixed" };
  }
  if (["dynamic_metal", "dynamic", "gold_rate", "rate_linked", "bullion_rate"].includes(clean)) {
    return { valid: true, value: "dynamic_metal" };
  }
  if (["quote_only", "quote", "quotation", "price_on_request", "on_request"].includes(clean)) {
    return { valid: true, value: "quote_only" };
  }
  return { valid: false, value: null };
}

function classifyMetalClassification(metalType?: string, purity?: string, categoryText?: string): string {
  const combined = `${metalType ?? ""} ${purity ?? ""} ${categoryText ?? ""}`.trim();
  if (!combined) return "other";
  if (NON_GOLD_MATERIAL_REGEX.test(combined)) return "fashion";
  if (GOLD_MATERIAL_REGEX.test(combined)) return "gold";
  if (/\b(silver|sterling|925)\b/i.test(combined)) return "silver";
  if (/\bplatinum\b/i.test(combined)) return "platinum";
  if (/\b(diamond|solitaire)\b/i.test(combined)) return "diamond";
  if (/\b(gemstone|ruby|emerald|sapphire|pearl)\b/i.test(combined)) return "gemstone";
  return "other";
}

function parseImageFilenameList(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parses raw CSV string content into key-value records.
 * Handles quoted cells with embedded commas safely.
 */
export function parseCsvText(csvText: string): Array<Record<string, string>> {
  const cleanText = csvText.replace(/^\uFEFF/, "").trim();
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return [];
  }

  const rawHeaders = splitCsvLine(lines[0]);
  const headers = rawHeaders.map(normalizeHeader);

  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i++) {
    const values = splitCsvLine(lines[i]);
    const record: Record<string, string> = {};

    headers.forEach((header, idx) => {
      record[header] = values[idx] !== undefined ? values[idx].trim() : "";
    });

    if (Object.values(record).some((v) => v.length > 0)) {
      records.push(record);
    }
  }

  return records;
}

/**
 * Converts a parsed 2D spreadsheet row matrix (from `.xlsx`) into normalized records.
 */
export function normalizeSpreadsheetMatrix(rows: string[][]): Array<Record<string, string>> {
  if (!rows || rows.length < 2) return [];
  const headers = rows[0].map(normalizeHeader);
  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = row[idx] !== undefined ? String(row[idx]).trim() : "";
    });
    if (Object.values(record).some((v) => v.length > 0)) {
      records.push(record);
    }
  }

  return records;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let insideQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (char === '"') {
      if (insideQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === "," && !insideQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  result.push(current);
  return result;
}

export function validateParsedCatalogueRecords(
  records: Array<Record<string, string>>,
  options: CatalogueImportOptions = {}
): ImportPreviewResult {
  const rowErrors: RowValidationError[] = [];
  const stagedRecords: StagedProductRecord[] = [];
  const failedRows: FailedImportRowRecord[] = [];
  const seenNormalizedSkus = new Map<string, number>();

  records.forEach((rec, idx) => {
    const rowIndex = idx + 2; // 1-indexed accounting for header row
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const rawCatVal = rec.categoryId?.trim() || "";
    const isCatUuid = uuidRegex.test(rawCatVal);
    const categoryLabel = (!isCatUuid && rawCatVal) || rec.categoryName?.trim() || undefined;
    const subcategoryLabel = rec.subcategory?.trim() || undefined;
    const productTypeLabel = rec.productType?.trim() || undefined;

    const attributes: Record<string, unknown> = {};
    if (categoryLabel) attributes.categoryLabel = categoryLabel;
    if (subcategoryLabel) attributes.subcategoryLabel = subcategoryLabel;
    if (productTypeLabel) attributes.productTypeLabel = productTypeLabel;
    if (rec.purity?.trim()) attributes.purity = rec.purity.trim();
    if (rec.metalType?.trim()) attributes.metalType = rec.metalType.trim();
    if (rec.metalColour?.trim()) attributes.metalColour = rec.metalColour.trim();
    if (rec.finish?.trim()) attributes.finish = rec.finish.trim();
    if (rec.hallmark?.trim()) attributes.hallmark = rec.hallmark.trim();
    if (rec.huid?.trim()) attributes.huid = rec.huid.trim().toUpperCase();
    if (rec.stoneDetails?.trim()) attributes.stoneDetails = rec.stoneDetails.trim();
    if (rec.stoneType?.trim()) attributes.stoneType = rec.stoneType.trim();
    if (rec.settingType?.trim()) attributes.settingType = rec.settingType.trim();
    if (rec.stoneCertification?.trim()) attributes.stoneCertification = rec.stoneCertification.trim();
    if (rec.ringSize?.trim()) attributes.ringSize = rec.ringSize.trim();
    if (rec.occasion?.trim()) attributes.occasion = rec.occasion.trim();
    if (rec.designStyle?.trim()) attributes.designStyle = rec.designStyle.trim();
    if (rec.genderTarget?.trim()) attributes.genderTarget = rec.genderTarget.trim();

    const skuCheck = validateNormalizedSku(rec.sku);
    const normalizedSku = normalizeSku(rec.sku);
    const rawStockMode = rec.stockMode?.trim().toLowerCase() || undefined;

    const rowSpecificErrors: RowValidationError[] = [];

    if (!skuCheck.ok) {
      rowSpecificErrors.push({
        rowIndex,
        field: "sku",
        error: skuCheck.error || "Invalid SKU format.",
        rawValue: rec.sku,
        sku: rec.sku || null,
        title: rec.title,
      });
    } else if (normalizedSku) {
      const priorRow = seenNormalizedSkus.get(normalizedSku);
      if (priorRow !== undefined) {
        rowSpecificErrors.push({
          rowIndex,
          field: "sku",
          error: `Duplicate SKU '${normalizedSku}' already appears in CSV row ${priorRow}.`,
          rawValue: rec.sku,
          sku: normalizedSku,
          title: rec.title,
        });
      } else {
        seenNormalizedSkus.set(normalizedSku, rowIndex);
      }
    }

    // Parse optional numeric fields strictly
    let parsedPrice: number | null = null;
    if (rec.price !== undefined && rec.price.trim() !== "") {
      const stripped = rec.price.replace(/[₹,\s]/g, "");
      const num = Number(stripped);
      if (!Number.isFinite(num) || num <= 0) {
        rowSpecificErrors.push({
          rowIndex,
          field: "price",
          error: "Price must be a valid positive number greater than 0.",
          rawValue: rec.price,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      } else {
        parsedPrice = Math.round(num * 100) / 100;
      }
    }

    const pricingModeCheck = normalizePricingModeInput(rec.pricingMode);
    if (!pricingModeCheck.valid) {
      rowSpecificErrors.push({
        rowIndex,
        field: "pricingMode",
        error: `Unsupported pricing mode '${rec.pricingMode}'. Use manual_fixed, dynamic_metal, or quote_only.`,
        rawValue: rec.pricingMode,
        sku: normalizedSku ?? rec.sku ?? null,
        title: rec.title,
      });
    }

    let parsedStockQty: number | null | undefined = undefined;
    if (rec.stockQuantity !== undefined && rec.stockQuantity.trim() !== "") {
      const num = Number(rec.stockQuantity.trim());
      if (!Number.isInteger(num) || num < 0 || num > 100000) {
        rowSpecificErrors.push({
          rowIndex,
          field: "stockQuantity",
          error: "Stock quantity must be a whole integer between 0 and 100,000.",
          rawValue: rec.stockQuantity,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      } else {
        parsedStockQty = num;
      }
    }

    let parsedPurchaseMode: ProductPurchaseModeSchema | null | undefined = undefined;
    if (rec.purchaseMode !== undefined && rec.purchaseMode.trim() !== "") {
      const normMode = normalizePurchaseMode(rec.purchaseMode);
      if (!normMode) {
        rowSpecificErrors.push({
          rowIndex,
          field: "purchaseMode",
          error: `Unsupported purchase mode '${rec.purchaseMode}'. Use DIRECT_PURCHASE, QUOTATION_REQUIRED, or both.`,
          rawValue: rec.purchaseMode,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      } else {
        parsedPurchaseMode = normMode;
      }
    }

    let parsedFulfilment: ProductFulfilmentSchema | undefined = undefined;
    if (rec.fulfilmentOptions !== undefined && rec.fulfilmentOptions.trim() !== "") {
      const rawF = rec.fulfilmentOptions.trim().toLowerCase().replace(/[\s&-]+/g, "_");
      const allowedFulfilmentAliases = new Set([
        "collect_only",
        "shop_collect",
        "shop_and_collect",
        "collection_only",
        "pickup_only",
        "deliver_only",
        "delivery_only",
        "shop_deliver",
        "shop_and_deliver",
        "home_delivery",
        "both",
        "collect_and_deliver",
        "all",
      ]);
      if (!allowedFulfilmentAliases.has(rawF)) {
        rowSpecificErrors.push({
          rowIndex,
          field: "fulfilmentOptions",
          error: `Unsupported fulfilment option '${rec.fulfilmentOptions}'. Use collect_only, deliver_only, or both.`,
          rawValue: rec.fulfilmentOptions,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      } else {
        parsedFulfilment = normalizeFulfilmentOption(rec.fulfilmentOptions);
      }
    }

    const customCheck = normalizeBooleanInput(rec.customisationAvailable);
    if (!customCheck.valid) {
      rowSpecificErrors.push({
        rowIndex,
        field: "customisationAvailable",
        error: `Customisation availability '${rec.customisationAvailable}' must be Yes/No or true/false.`,
        rawValue: rec.customisationAvailable,
        sku: normalizedSku ?? rec.sku ?? null,
        title: rec.title,
      });
    }

    const requestedStatus = options.forceDraft
      ? "draft"
      : rec.status
        ? rec.status.trim().toLowerCase()
        : undefined;

    const rawPayload: Record<string, unknown> = {
      title: rec.title || undefined,
      description: rec.description || undefined,
      sku: skuCheck.ok ? (skuCheck.normalized ?? undefined) : rec.sku,
      categoryId: isCatUuid ? rawCatVal : undefined,
      status: requestedStatus,
      availabilityStatus: rec.availabilityStatus
        ? rec.availabilityStatus.trim().toLowerCase()
        : undefined,
      stockMode: rawStockMode,
      ...(parsedFulfilment ? { fulfilmentOptions: parsedFulfilment } : {}),
      ...(parsedPurchaseMode ? { purchaseMode: parsedPurchaseMode } : {}),
      ...(customCheck.value !== null ? { customisationAvailable: customCheck.value } : {}),
      ...(parsedStockQty !== undefined ? { initialStockQuantity: parsedStockQty } : {}),
      attributes,
      pricing: {},
      metadata: {},
    };

    if (rec.grossWeight) {
      const num = Number(rec.grossWeight);
      rawPayload.grossWeight = Number.isNaN(num) ? rec.grossWeight : num;
    }

    if (rec.netWeight) {
      const num = Number(rec.netWeight);
      rawPayload.netWeight = Number.isNaN(num) ? rec.netWeight : num;
    }

    const parseResult = productCreateSchema.safeParse(rawPayload);

    if (!parseResult.success) {
      parseResult.error.issues.forEach((issue) => {
        const fieldName = issue.path.join(".") || "row";
        rowSpecificErrors.push({
          rowIndex,
          field: fieldName,
          error: issue.message,
          rawValue: rawPayload[fieldName],
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      });
    } else {
      const weightCheck = validatePhysicalWeights(
        parseResult.data.grossWeight,
        parseResult.data.netWeight
      );
      if (!weightCheck.valid) {
        rowSpecificErrors.push({
          rowIndex,
          field: "netWeight",
          error: weightCheck.message || "Net weight cannot exceed gross weight.",
          rawValue: parseResult.data.netWeight,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      }
    }

    const metalClassification = classifyMetalClassification(
      rec.metalType,
      rec.purity,
      categoryLabel || subcategoryLabel
    );
    const effectivePricingMode: BulkPricingMode | null =
      pricingModeCheck.value ??
      (parsedPrice !== null
        ? "manual_fixed"
        : parsedPurchaseMode === "quote_only"
          ? "quote_only"
          : null);

    // Category/material-appropriate commercial rules:
    // - Artificial/fashion items do NOT require purity or gold weights
    // - Dynamic bullion rate items require metal purity & weight
    // - Manual fixed or direct_buy without dynamic pricing requires a positive price
    if (effectivePricingMode === "dynamic_metal") {
      if (!["gold", "silver", "platinum"].includes(metalClassification)) {
        rowSpecificErrors.push({
          rowIndex,
          field: "metalType",
          error: "Dynamic rate pricing requires a rate-linked precious metal (Gold, Silver, or Platinum).",
          rawValue: rec.metalType,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      }
      if (!rec.purity?.trim()) {
        rowSpecificErrors.push({
          rowIndex,
          field: "purity",
          error: "Purity (e.g. 22K, 18K, 925) is required when pricingMode is dynamic_metal.",
          rawValue: rec.purity,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      }
      const hasPositiveWeight =
        (typeof rawPayload.netWeight === "number" && rawPayload.netWeight > 0) ||
        (typeof rawPayload.grossWeight === "number" && rawPayload.grossWeight > 0);
      if (!hasPositiveWeight) {
        rowSpecificErrors.push({
          rowIndex,
          field: "netWeight",
          error: "A positive netWeight or grossWeight (grams) is required for dynamic_metal pricing.",
          rawValue: rec.netWeight || rec.grossWeight,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      }
    } else if (effectivePricingMode === "manual_fixed" && parsedPrice === null) {
      rowSpecificErrors.push({
        rowIndex,
        field: "price",
        error: "Positive fixed price is required when pricingMode is manual_fixed.",
        rawValue: rec.price,
        sku: normalizedSku ?? rec.sku ?? null,
        title: rec.title,
      });
    } else if (
      (parsedPurchaseMode === "direct_buy" || parsedPurchaseMode === "both") &&
      parsedPrice === null
    ) {
      rowSpecificErrors.push({
        rowIndex,
        field: "price",
        error: "Direct Purchase items require a positive Price (or dynamic_metal weight + purity).",
        rawValue: rec.price,
        sku: normalizedSku ?? rec.sku ?? null,
        title: rec.title,
      });
    }

    if (rowSpecificErrors.length === 0 && parseResult.success) {
      if (normalizedSku) {
        seenNormalizedSkus.set(normalizedSku, rowIndex);
      }
      const modeTracking = resolveStockModeAndTracking({
        stockMode: rawStockMode ? parseResult.data.stockMode : undefined,
        availabilityStatus: parseResult.data.availabilityStatus,
      });

      const imageFilenames = parseImageFilenameList(rec.imageFilenames);
      const mergedMetadata: Record<string, unknown> = {
        ...(parseResult.data.metadata || {}),
      };
      if (parsedPurchaseMode) {
        mergedMetadata.purchaseMode = parsedPurchaseMode;
      }
      if (customCheck.value !== null) {
        mergedMetadata.customisationAvailable = customCheck.value;
      }

      let parsedCompareAtPrice: number | null = null;
      if (rec.compareAtPrice !== undefined && rec.compareAtPrice.trim() !== "") {
        const strippedCompare = rec.compareAtPrice.replace(/[₹,\s]/g, "");
        const cmpNum = Number(strippedCompare);
        if (Number.isFinite(cmpNum) && cmpNum > 0) {
          parsedCompareAtPrice = Math.round(cmpNum * 100) / 100;
        }
      }
      if (
        parsedCompareAtPrice !== null &&
        parsedPrice !== null &&
        parsedCompareAtPrice <= parsedPrice
      ) {
        rowSpecificErrors.push({
          rowIndex,
          field: "compareAtPrice",
          error: "Compare At Price must be greater than Selling Price.",
          rawValue: rec.compareAtPrice,
          sku: normalizedSku ?? rec.sku ?? null,
          title: rec.title,
        });
      }

      let parsedLowStockThreshold: number | undefined = undefined;
      if (rec.lowStockThreshold !== undefined && rec.lowStockThreshold.trim() !== "") {
        const thr = Number(rec.lowStockThreshold.trim());
        if (Number.isInteger(thr) && thr >= 0 && thr <= 10000) {
          parsedLowStockThreshold = thr;
        }
      }

      const rawSameDay = rec.sameDayEligible?.trim().toLowerCase();
      const parsedSameDay =
        rawSameDay === "yes" || rawSameDay === "true" || rawSameDay === "1";

      const resolvedMat =
        normalizeProductMaterial(rec.metalType) ??
        (metalClassification !== "unknown"
          ? normalizeProductMaterial(metalClassification)
          : null);

      stagedRecords.push({
        ...parseResult.data,
        sku: skuCheck.normalized ?? undefined,
        stockMode: modeTracking.stockMode,
        trackInventory: modeTracking.trackInventory,
        materialType: resolvedMat,
        compareAtPrice: parsedCompareAtPrice,
        fixedPriceInr: parsedPrice,
        sameDayEligible: parsedSameDay,
        lowStockThreshold: parsedLowStockThreshold,
        styleTags: rec.designStyle?.trim() ? [rec.designStyle.trim()] : [],
        occasionTags: rec.occasion?.trim() ? [rec.occasion.trim()] : [],
        metadata: mergedMetadata,
        previewId: `prev_${idx}_${rowIndex}`,
        rowIndex,
        categoryLabel: categoryLabel ?? null,
        subcategoryLabel: subcategoryLabel ?? null,
        productTypeLabel: productTypeLabel ?? null,
        price: parsedPrice,
        pricingMode: effectivePricingMode,
        metalClassification,
        imageFilenames,
      });
    } else {
      rowErrors.push(...rowSpecificErrors);
      failedRows.push({
        rowIndex,
        rawRecord: rec,
        errors: rowSpecificErrors,
      });
    }
  });

  const duplicateSkuCount = rowErrors.filter((e) =>
    /duplicate sku/i.test(e.error)
  ).length;
  const missingRequiredCount = rowErrors.filter((e) =>
    ["title", "purity", "stockQuantity"].includes(e.field) ||
    /required/i.test(e.error)
  ).length;
  const invalidPriceWeightCount = rowErrors.filter((e) =>
    ["price", "grossWeight", "netWeight"].includes(e.field)
  ).length;

  const basePreview: ImportPreviewResult = {
    totalRows: records.length,
    validCount: stagedRecords.length,
    errorCount: rowErrors.length,
    isAllValid: rowErrors.length === 0,
    duplicateSkuCount,
    missingRequiredCount,
    invalidPriceWeightCount,
    missingImagesCount: 0,
    matchedImagesCount: 0,
    unmatchedImageFilenames: [],
    stagedRecords,
    rowErrors,
    failedRows,
  };

  if (options.availableImageFilenames && options.availableImageFilenames.length > 0) {
    return attachImageMatchPreviewToImportResult(basePreview, options.availableImageFilenames);
  }

  return basePreview;
}

/**
 * Matches uploaded image filenames (e.g., from a ZIP archive or folder picker) against staged rows
 * and computes per-row matched/missing image telemetry.
 */
export function attachImageMatchPreviewToImportResult(
  preview: ImportPreviewResult,
  availableImageFilenames: string[]
): ImportPreviewResult {
  const incoming: IncomingUploadImage[] = availableImageFilenames.map((filename) => ({
    filename,
  }));

  const matchSummary: ImageMatchSummary<IncomingUploadImage> = matchImagesToCatalogueTargets(
    preview.stagedRecords.map((rec) => ({
      id: rec.previewId,
      sku: rec.sku,
      title: rec.title,
      declaredFilenames: rec.imageFilenames,
    })),
    incoming
  );

  let missingImagesCount = 0;
  const enrichedStaged = preview.stagedRecords.map((rec) => {
    const matched = (matchSummary.matchedByTargetId[rec.previewId] ?? []).map((m) => m.filename);
    const missingExpected = matchSummary.missingExpectedByTargetId[rec.previewId] ?? [];
    if (matched.length === 0 || missingExpected.length > 0) {
      missingImagesCount += 1;
    }
    return {
      ...rec,
      matchedImageFilenames: matched,
      missingImageFilenames: missingExpected,
    };
  });

  return {
    ...preview,
    stagedRecords: enrichedStaged,
    missingImagesCount,
    matchedImagesCount: matchSummary.matchedCount,
    unmatchedImageFilenames: matchSummary.unmatchedFilenames,
  };
}

/**
 * Validates parsed CSV rows against product catalogue schema.
 * Enforces normalized SKU format/deduplication, category-appropriate weight/purity/price rules,
 * stockMode rules, and purchaseMode normalization.
 */
export function validateCatalogueImport(
  csvContent: string,
  options: CatalogueImportOptions = {}
): ImportPreviewResult {
  const records = parseCsvText(csvContent);
  return validateParsedCatalogueRecords(records, options);
}

function escapeCsvCellForReport(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

/**
 * Builds a downloadable CSV of failed rows with Row #, Error Summary, and original row columns
 * so jewellers can fix issues and re-upload cleanly.
 */
export function buildFailedRowsCsv(preview: ImportPreviewResult): string {
  if (!preview.failedRows || preview.failedRows.length === 0) {
    return "";
  }

  const headers = [
    "rowNumber",
    "errorSummary",
    ...CATALOGUE_IMPORT_TEMPLATE_HEADERS,
  ];

  const keyByTemplateHeader: Array<string> = [
    "sku",
    "title",
    "categoryName",
    "subcategory",
    "metalType",
    "purity",
    "grossWeight",
    "netWeight",
    "stoneType",
    "description",
    "price",
    "pricingMode",
    "stockQuantity",
    "availabilityStatus",
    "purchaseMode",
    "fulfilmentOptions",
    "customisationAvailable",
    "imageFilenames",
    "status",
  ];

  const rows = preview.failedRows.map((fr) => {
    const errorSummary = fr.errors.map((e) => `[${e.field}] ${e.error}`).join(" | ");
    const r = fr.rawRecord;
    const catVal = r.categoryId || r.categoryName || "";
    const mappedCells = keyByTemplateHeader.map((k, idx) =>
      idx === 2 ? catVal : r[k] ?? ""
    );
    return [fr.rowIndex, errorSummary, ...mappedCells]
      .map(escapeCsvCellForReport)
      .join(",");
  });

  return [headers.map(escapeCsvCellForReport).join(","), ...rows].join("\n");
}
