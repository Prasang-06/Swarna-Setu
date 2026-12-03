import {
  normalizeSku,
  productCreateSchema,
  resolveStockModeAndTracking,
  validateNormalizedSku,
  validatePhysicalWeights,
  type ProductCreateInput,
} from "./schemas";

export interface RowValidationError {
  rowIndex: number;
  field: string;
  error: string;
  rawValue?: unknown;
}

export interface StagedProductRecord extends ProductCreateInput {
  previewId: string;
  rowIndex: number;
}

export interface ImportPreviewResult {
  totalRows: number;
  validCount: number;
  errorCount: number;
  isAllValid: boolean;
  stagedRecords: StagedProductRecord[];
  rowErrors: RowValidationError[];
}

/**
 * Normalizes header keys into standard schema property names.
 * Accommodates diverse spreadsheet conventions without strict casing demands.
 */
function normalizeHeader(header: string): string {
  const clean = header.trim().toLowerCase().replace(/[\s_-]+/g, "");
  switch (clean) {
    case "title":
    case "productname":
    case "name":
    case "itemname":
      return "title";
    case "description":
    case "desc":
      return "description";
    case "sku":
    case "itemcode":
    case "productcode":
      return "sku";
    case "grossweight":
    case "grosswt":
    case "weight":
      return "grossWeight";
    case "netweight":
    case "netwt":
      return "netWeight";
    case "status":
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
    case "purity":
      return "purity";
    case "metal":
    case "metaltype":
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
    default:
      return header.trim();
  }
}

/**
 * Parses raw CSV string content into key-value records.
 * Handles quoted cells with embedded commas safely.
 */
export function parseCsvText(csvText: string): Array<Record<string, string>> {
  const lines = csvText.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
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

    records.push(record);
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

/**
 * Validates parsed CSV rows against product catalogue schema.
 * Enforces normalized SKU format/deduplication, net<=gross weights, and stockMode rules.
 * Stock counts are never mutated directly through CSV imports.
 */
export function validateCatalogueImport(csvContent: string): ImportPreviewResult {
  const records = parseCsvText(csvContent);
  const rowErrors: RowValidationError[] = [];
  const stagedRecords: StagedProductRecord[] = [];
  const seenNormalizedSkus = new Map<string, number>();

  records.forEach((rec, idx) => {
    const rowIndex = idx + 2; // 1-indexed, accounting for header row

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const rawCatVal = rec.categoryId?.trim() || "";
    const isCatUuid = uuidRegex.test(rawCatVal);
    const categoryLabel = (!isCatUuid && rawCatVal) || rec.categoryName?.trim() || undefined;

    const attributes: Record<string, unknown> = {};
    if (categoryLabel) attributes.categoryLabel = categoryLabel;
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

    const rawPayload: Record<string, unknown> = {
      title: rec.title || undefined,
      description: rec.description || undefined,
      sku: skuCheck.ok ? (skuCheck.normalized ?? undefined) : rec.sku,
      categoryId: isCatUuid ? rawCatVal : undefined,
      status: rec.status ? rec.status.trim().toLowerCase() : undefined,
      availabilityStatus: rec.availabilityStatus
        ? rec.availabilityStatus.trim().toLowerCase()
        : undefined,
      stockMode: rawStockMode,
      attributes,
      pricing: {},
      metadata: {},
    };

    if (rec.grossWeight) {
      const num = parseFloat(rec.grossWeight);
      rawPayload.grossWeight = isNaN(num) ? rec.grossWeight : num;
    }

    if (rec.netWeight) {
      const num = parseFloat(rec.netWeight);
      rawPayload.netWeight = isNaN(num) ? rec.netWeight : num;
    }

    const rowSpecificErrors: RowValidationError[] = [];

    if (!skuCheck.ok) {
      rowSpecificErrors.push({
        rowIndex,
        field: "sku",
        error: skuCheck.error || "Invalid SKU format.",
        rawValue: rec.sku,
      });
    } else if (normalizedSku) {
      const priorRow = seenNormalizedSkus.get(normalizedSku);
      if (priorRow !== undefined) {
        rowSpecificErrors.push({
          rowIndex,
          field: "sku",
          error: `Duplicate SKU '${normalizedSku}' already appears in CSV row ${priorRow}.`,
          rawValue: rec.sku,
        });
      }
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
        });
      }
    }

    if (rowSpecificErrors.length === 0 && parseResult.success) {
      if (normalizedSku) {
        seenNormalizedSkus.set(normalizedSku, rowIndex);
      }
      const modeTracking = resolveStockModeAndTracking({
        stockMode: rawStockMode ? parseResult.data.stockMode : undefined,
        availabilityStatus: parseResult.data.availabilityStatus,
      });

      stagedRecords.push({
        ...parseResult.data,
        sku: skuCheck.normalized ?? undefined,
        stockMode: modeTracking.stockMode,
        trackInventory: modeTracking.trackInventory,
        previewId: `prev_${idx}_${rowIndex}`,
        rowIndex,
      });
    } else {
      rowErrors.push(...rowSpecificErrors);
    }
  });

  return {
    totalRows: records.length,
    validCount: stagedRecords.length,
    errorCount: rowErrors.length,
    isAllValid: rowErrors.length === 0,
    stagedRecords,
    rowErrors,
  };
}
