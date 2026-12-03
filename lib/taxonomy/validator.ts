import type {
  AttributeDefinitionDTO,
  AttributeInputMap,
  AttributeOptionDTO,
  EffectiveCategoryAttributeDTO,
  SerializedProductAttributeValue,
} from "./types";
import { formatAttributeDisplayValue } from "./tree";

export interface ExistingProductAttributeRecord {
  attributeId: string;
  code: string;
  valueText: string | null;
  valueNumber: number | null;
  valueBoolean: boolean | null;
  valueJson: unknown;
  valueUnit: string | null;
  valueDate: string | null;
}

export interface ValidatedAttributeUpsert {
  attributeId: string;
  code: string;
  valueText: string | null;
  valueNumber: number | null;
  valueBoolean: boolean | null;
  valueJson: string[] | null;
  valueUnit: string | null;
  valueDate: Date | null;
}

export interface ProductAttributeValidationIssue {
  field: string;
  code: string;
  message: string;
}

export interface ValidateProductAttributesParams {
  categoryId: string | null;
  effectiveAttributes: EffectiveCategoryAttributeDTO[];
  allDefinitions: AttributeDefinitionDTO[];
  existingValues: ExistingProductAttributeRecord[];
  submittedAttributeValues?: AttributeInputMap;
  legacyAttributesBag?: Record<string, unknown>;
  removeLegacyAttributeIds?: string[];
  enforceRequired: boolean;
  tolerantOfUnchangedInactive?: boolean;
}

export interface ValidateProductAttributesResult {
  valid: boolean;
  issues: ProductAttributeValidationIssue[];
  upserts: ValidatedAttributeUpsert[];
  deleteAttributeIds: string[];
  derivedLegacyJson: Record<string, unknown>;
}

const LEGACY_KEY_TO_CODE: Record<string, string> = {
  purity: "purity",
  metalType: "metal_type",
  metal_type: "metal_type",
  metalColour: "metal_colour",
  metal_colour: "metal_colour",
  finish: "finish",
  hallmark: "hallmark",
  huid: "huid",
  stoneType: "stone_type",
  stone_type: "stone_type",
  stoneDetails: "stone_details_legacy",
  settingType: "setting_type",
  setting_type: "setting_type",
  stoneCertification: "stone_certification",
  stone_certification: "stone_certification",
  ringSize: "ring_size",
  ring_size: "ring_size",
  occasion: "occasion",
  designStyle: "design_style",
  design_style: "design_style",
  genderTarget: "gender_target",
  gender_target: "gender_target",
};

const OPTION_VALUE_SYNONYMS: Record<string, Record<string, string | string[]>> = {
  purity: {
    "916": "22K",
    "22k (916)": "22K",
    "22k": "22K",
    "750": "18K",
    "18k (750)": "18K",
    "18k": "18K",
    "999": "24K",
    "24k (999)": "24K",
    "24k": "24K",
    "585": "14K",
    "14k (585)": "14K",
    "14k": "14K",
    "925": ["925", "925 Silver"],
    "925 silver": ["925", "925 Silver"],
    "925 sterling silver": ["925", "925 Silver"],
    "995": "24K",
    "950": ["950", "950 Platinum"],
    "950 platinum": ["950", "950 Platinum"],
  },
  metal_type: {
    "yellow gold": "gold",
    "rose gold": ["rose_gold_alloy", "Gold"],
    "white gold": ["white_gold_alloy", "Gold"],
    gold: "gold",
    silver: "silver",
    platinum: "platinum",
    diamond: "gold",
  },
};

function isValidIsoDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [yStr, mStr, dStr] = raw.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function resolveOptionMatch(
  def: AttributeDefinitionDTO,
  rawCandidate: string,
  includeInactive: boolean
): AttributeOptionDTO | null {
  const trimmed = rawCandidate.trim();
  const lower = trimmed.toLowerCase();
  const pool = includeInactive ? def.options : def.options.filter((o) => o.isActive);

  // 1. Exact value match
  const exactVal = pool.find((o) => o.value === trimmed || o.value.toLowerCase() === lower);
  if (exactVal) return exactVal;

  // 2. Exact label match
  const exactLabel = pool.find((o) => o.label.toLowerCase() === lower);
  if (exactLabel) return exactLabel;

  // 3. Canonical synonym lookup (e.g. "916" -> "22K", "Yellow Gold" -> "gold")
  const syn = OPTION_VALUE_SYNONYMS[def.code]?.[lower];
  if (syn) {
    const candidates = Array.isArray(syn) ? syn : [syn];
    for (const candidate of candidates) {
      const synMatch = pool.find((o) => o.value.toLowerCase() === candidate.toLowerCase());
      if (synMatch) return synMatch;
    }
  }

  return null;
}

function existingRecordToRawValue(
  def: AttributeDefinitionDTO,
  rec: ExistingProductAttributeRecord
): { value: string | number | boolean | string[] | null; unit: string | null } {
  switch (def.dataType) {
    case "text":
    case "single_select":
      return { value: rec.valueText, unit: null };
    case "number":
      return { value: rec.valueNumber, unit: null };
    case "measurement":
      return { value: rec.valueNumber, unit: rec.valueUnit };
    case "boolean":
      return { value: rec.valueBoolean, unit: null };
    case "multi_select":
      return {
        value: Array.isArray(rec.valueJson)
          ? rec.valueJson.filter((v): v is string => typeof v === "string")
          : null,
        unit: null,
      };
    case "date":
      return { value: rec.valueDate, unit: null };
    default:
      return { value: rec.valueText, unit: rec.valueUnit };
  }
}

function valuesEqual(
  def: AttributeDefinitionDTO,
  nextUpsert: ValidatedAttributeUpsert,
  existing: ExistingProductAttributeRecord | undefined
): boolean {
  if (!existing) return false;
  if (def.dataType === "multi_select") {
    const a = Array.isArray(nextUpsert.valueJson) ? [...nextUpsert.valueJson].sort() : [];
    const b = Array.isArray(existing.valueJson)
      ? existing.valueJson.filter((x): x is string => typeof x === "string").sort()
      : [];
    return a.length === b.length && a.every((v, idx) => v === b[idx]);
  }
  if (def.dataType === "boolean") {
    return nextUpsert.valueBoolean === existing.valueBoolean;
  }
  if (def.dataType === "number" || def.dataType === "measurement") {
    return (
      nextUpsert.valueNumber === existing.valueNumber &&
      (def.dataType !== "measurement" || (nextUpsert.valueUnit ?? null) === (existing.valueUnit ?? null))
    );
  }
  if (def.dataType === "date") {
    const dStr = nextUpsert.valueDate ? nextUpsert.valueDate.toISOString().slice(0, 10) : null;
    return dStr === existing.valueDate;
  }
  return (nextUpsert.valueText ?? null) === (existing.valueText ?? null);
}

/**
 * Validates typed product attribute inputs against effective taxonomy rules, option lists,
 * numeric/regex/measurement constraints, and preserves legacy attributes safely on category switches.
 */
export function validateProductAttributes(
  params: ValidateProductAttributesParams
): ValidateProductAttributesResult {
  const issues: ProductAttributeValidationIssue[] = [];
  const defByCode = new Map(params.allDefinitions.map((d) => [d.code, d]));
  const defById = new Map(params.allDefinitions.map((d) => [d.id, d]));
  const effectiveByAttrId = new Map(
    params.effectiveAttributes.map((ea) => [ea.attribute.id, ea])
  );
  const existingByAttrId = new Map(
    params.existingValues.map((ev) => [ev.attributeId, ev])
  );

  const explicitRemoveSet = new Set(params.removeLegacyAttributeIds ?? []);

  // Merge submittedAttributeValues + mapped legacy attributes when explicit typed entry is absent
  const mergedInputEntries = new Map<
    string,
    { rawValue: unknown; rawUnit?: string | null; fromExplicitInput: boolean }
  >();

  if (params.legacyAttributesBag && typeof params.legacyAttributesBag === "object") {
    for (const [legacyKey, legacyVal] of Object.entries(params.legacyAttributesBag)) {
      const targetCode = LEGACY_KEY_TO_CODE[legacyKey] ?? legacyKey;
      const def = defByCode.get(targetCode);
      if (!def) continue;
      if (legacyVal === undefined) continue;
      if (explicitRemoveSet.has(def.id)) continue;
      mergedInputEntries.set(def.code, {
        rawValue: legacyVal,
        rawUnit: null,
        fromExplicitInput: false,
      });
    }
  }

  if (params.submittedAttributeValues && typeof params.submittedAttributeValues === "object") {
    for (const [key, entry] of Object.entries(params.submittedAttributeValues)) {
      const def = defByCode.get(key) ?? defById.get(key);
      if (!def) {
        issues.push({
          field: `attributeValues.${key}`,
          code: "UNKNOWN_ATTRIBUTE",
          message: `Unknown jewellery attribute code '${key}'.`,
        });
        continue;
      }

      if (entry && typeof entry === "object" && !Array.isArray(entry) && "value" in entry) {
        const typedEntry = entry as { value: unknown; unit?: string | null };
        mergedInputEntries.set(def.code, {
          rawValue: typedEntry.value,
          rawUnit: typedEntry.unit ?? null,
          fromExplicitInput: true,
        });
      } else {
        mergedInputEntries.set(def.code, {
          rawValue: entry,
          rawUnit: null,
          fromExplicitInput: true,
        });
      }
    }
  }

  const upserts: ValidatedAttributeUpsert[] = [];
  const deleteIds = new Set<string>(params.removeLegacyAttributeIds ?? []);

  // Process submitted/updated attribute entries
  for (const [code, inputEntry] of mergedInputEntries.entries()) {
    const def = defByCode.get(code);
    if (!def) continue;

    const existingRec = existingByAttrId.get(def.id);
    const isEffective = effectiveByAttrId.has(def.id);

    const isBlank =
      inputEntry.rawValue === null ||
      inputEntry.rawValue === undefined ||
      (typeof inputEntry.rawValue === "string" && inputEntry.rawValue.trim() === "") ||
      (Array.isArray(inputEntry.rawValue) && inputEntry.rawValue.length === 0);

    if (isBlank) {
      // Only delete attributes currently applicable to the active category (or if explicitly cleared via typed map).
      // Legacy attributes from a prior category are NEVER silently wiped simply by saving blank values for another category.
      if (isEffective || inputEntry.fromExplicitInput) {
        deleteIds.add(def.id);
      }
      continue;
    }

    // Enforce category applicability on new assignments (if category is selected)
    if (params.categoryId && !isEffective && inputEntry.fromExplicitInput) {
      // Check whether it is identical to an already stored legacy value on this product
      const existingRaw = existingRec ? existingRecordToRawValue(def, existingRec) : null;
      const unchangedLegacy =
        Boolean(existingRaw) &&
        JSON.stringify(existingRaw?.value) === JSON.stringify(inputEntry.rawValue);
      if (!unchangedLegacy) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INCOMPATIBLE_ATTRIBUTE",
          message: `Attribute '${def.label}' is not configured for the selected jewellery category.`,
        });
        continue;
      }
    }

    // Check active attribute definition
    if (!def.isActive) {
      const existingRaw = existingRec ? existingRecordToRawValue(def, existingRec) : null;
      const unchanged =
        params.tolerantOfUnchangedInactive &&
        existingRaw !== null &&
        String(existingRaw.value ?? "") === String(inputEntry.rawValue ?? "");
      if (!unchanged) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INACTIVE_ATTRIBUTE",
          message: `Attribute '${def.label}' is inactive and cannot be newly assigned.`,
        });
        continue;
      }
    }

    const rules = def.validationRules ?? {};
    const upsert: ValidatedAttributeUpsert = {
      attributeId: def.id,
      code: def.code,
      valueText: null,
      valueNumber: null,
      valueBoolean: null,
      valueJson: null,
      valueUnit: null,
      valueDate: null,
    };

    if (def.dataType === "text") {
      if (typeof inputEntry.rawValue !== "string" && typeof inputEntry.rawValue !== "number") {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_TYPE",
          message: `'${def.label}' must be a text value.`,
        });
        continue;
      }
      let str = String(inputEntry.rawValue).trim();
      if (rules.uppercase || def.code === "huid") {
        str = str.toUpperCase();
      }
      if (rules.minLength !== undefined && str.length < rules.minLength) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_LENGTH",
          message: `'${def.label}' must be at least ${rules.minLength} characters.`,
        });
        continue;
      }
      if (rules.maxLength !== undefined && str.length > rules.maxLength) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_LENGTH",
          message: `'${def.label}' cannot exceed ${rules.maxLength} characters.`,
        });
        continue;
      }
      if (rules.pattern) {
        const re = new RegExp(rules.pattern);
        if (!re.test(str)) {
          issues.push({
            field: `attributeValues.${def.code}`,
            code: "INVALID_PATTERN",
            message: rules.patternMessage || `'${def.label}' format is invalid.`,
          });
          continue;
        }
      }
      upsert.valueText = str;
    } else if (def.dataType === "number") {
      const parsed =
        typeof inputEntry.rawValue === "number"
          ? inputEntry.rawValue
          : typeof inputEntry.rawValue === "string"
            ? Number(inputEntry.rawValue.trim())
            : NaN;
      if (!Number.isFinite(parsed)) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_NUMBER",
          message: `'${def.label}' must be a valid finite number.`,
        });
        continue;
      }
      if (rules.integerOnly && !Number.isInteger(parsed)) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INTEGER_REQUIRED",
          message: `'${def.label}' must be a whole number.`,
        });
        continue;
      }
      if (rules.min !== undefined && parsed < rules.min) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "OUT_OF_RANGE",
          message: `'${def.label}' must be at least ${rules.min}.`,
        });
        continue;
      }
      if (rules.max !== undefined && parsed > rules.max) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "OUT_OF_RANGE",
          message: `'${def.label}' cannot exceed ${rules.max}.`,
        });
        continue;
      }
      upsert.valueNumber = parsed;
    } else if (def.dataType === "measurement") {
      const parsed =
        typeof inputEntry.rawValue === "number"
          ? inputEntry.rawValue
          : typeof inputEntry.rawValue === "string"
            ? Number(inputEntry.rawValue.trim())
            : NaN;
      if (!Number.isFinite(parsed)) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_MEASUREMENT",
          message: `'${def.label}' requires a valid numeric measurement.`,
        });
        continue;
      }
      if (rules.min !== undefined && parsed < rules.min) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "OUT_OF_RANGE",
          message: `'${def.label}' must be at least ${rules.min}.`,
        });
        continue;
      }
      if (rules.max !== undefined && parsed > rules.max) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "OUT_OF_RANGE",
          message: `'${def.label}' cannot exceed ${rules.max}.`,
        });
        continue;
      }

      const candidateUnit = (inputEntry.rawUnit ?? def.defaultUnit ?? def.unitOptions[0] ?? "").trim();
      if (def.unitOptions.length > 0 && !def.unitOptions.includes(candidateUnit)) {
        issues.push({
          field: `attributeValues.${def.code}.unit`,
          code: "INVALID_UNIT",
          message: `Unit '${candidateUnit || "(empty)"}' is invalid for '${def.label}'. Allowed: ${def.unitOptions.join(", ")}.`,
        });
        continue;
      }
      upsert.valueNumber = parsed;
      upsert.valueUnit = candidateUnit || null;
    } else if (def.dataType === "boolean") {
      let boolVal: boolean | null = null;
      if (typeof inputEntry.rawValue === "boolean") {
        boolVal = inputEntry.rawValue;
      } else if (typeof inputEntry.rawValue === "string") {
        const lower = inputEntry.rawValue.trim().toLowerCase();
        if (lower === "true" || lower === "yes" || lower === "1") boolVal = true;
        if (lower === "false" || lower === "no" || lower === "0") boolVal = false;
      }
      if (boolVal === null) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_BOOLEAN",
          message: `'${def.label}' must be true or false.`,
        });
        continue;
      }
      upsert.valueBoolean = boolVal;
    } else if (def.dataType === "single_select") {
      if (typeof inputEntry.rawValue !== "string") {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_OPTION",
          message: `'${def.label}' requires a valid option string.`,
        });
        continue;
      }
      const activeMatch = resolveOptionMatch(def, inputEntry.rawValue, false);
      if (activeMatch) {
        upsert.valueText = activeMatch.value;
      } else {
        const inactiveMatch = resolveOptionMatch(def, inputEntry.rawValue, true);
        const canKeepLegacy =
          Boolean(inactiveMatch) &&
          Boolean(params.tolerantOfUnchangedInactive) &&
          Boolean(existingRec?.valueText) &&
          inactiveMatch!.value === existingRec!.valueText;
        if (!canKeepLegacy) {
          issues.push({
            field: `attributeValues.${def.code}`,
            code: inactiveMatch ? "INACTIVE_OPTION" : "INVALID_OPTION",
            message: inactiveMatch
              ? `Option '${inputEntry.rawValue}' for '${def.label}' is inactive and cannot be newly selected.`
              : `'${inputEntry.rawValue}' is not an allowed option for '${def.label}'.`,
          });
          continue;
        }
        upsert.valueText = inactiveMatch!.value;
      }
    } else if (def.dataType === "multi_select") {
      const listRaw = Array.isArray(inputEntry.rawValue)
        ? inputEntry.rawValue
        : typeof inputEntry.rawValue === "string"
          ? inputEntry.rawValue.split(",").map((s) => s.trim()).filter(Boolean)
          : null;

      if (!listRaw) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_MULTI_SELECT",
          message: `'${def.label}' must be an array of option values.`,
        });
        continue;
      }

      const existingSet = new Set(
        Array.isArray(existingRec?.valueJson)
          ? existingRec.valueJson.filter((x): x is string => typeof x === "string")
          : []
      );
      const resolvedVals: string[] = [];
      let badOption = false;

      for (const item of listRaw) {
        if (typeof item !== "string" || !item.trim()) {
          badOption = true;
          issues.push({
            field: `attributeValues.${def.code}`,
            code: "INVALID_OPTION",
            message: `Every entry in '${def.label}' must be a valid option.`,
          });
          break;
        }
        const activeMatch = resolveOptionMatch(def, item, false);
        if (activeMatch) {
          if (!resolvedVals.includes(activeMatch.value)) resolvedVals.push(activeMatch.value);
        } else {
          const inactiveMatch = resolveOptionMatch(def, item, true);
          const canKeep =
            Boolean(inactiveMatch) &&
            Boolean(params.tolerantOfUnchangedInactive) &&
            existingSet.has(inactiveMatch!.value);
          if (!canKeep) {
            badOption = true;
            issues.push({
              field: `attributeValues.${def.code}`,
              code: inactiveMatch ? "INACTIVE_OPTION" : "INVALID_OPTION",
              message: inactiveMatch
                ? `Option '${item}' in '${def.label}' is inactive and cannot be newly selected.`
                : `'${item}' is not a valid option for '${def.label}'.`,
            });
            break;
          }
          if (!resolvedVals.includes(inactiveMatch!.value)) resolvedVals.push(inactiveMatch!.value);
        }
      }
      if (badOption) continue;
      upsert.valueJson = resolvedVals;
    } else if (def.dataType === "date") {
      if (typeof inputEntry.rawValue !== "string" || !isValidIsoDate(inputEntry.rawValue.trim())) {
        issues.push({
          field: `attributeValues.${def.code}`,
          code: "INVALID_DATE",
          message: `'${def.label}' must be a valid YYYY-MM-DD calendar date.`,
        });
        continue;
      }
      upsert.valueDate = new Date(`${inputEntry.rawValue.trim()}T00:00:00.000Z`);
    }

    if (!valuesEqual(def, upsert, existingRec)) {
      upserts.push(upsert);
    }
    if (!explicitRemoveSet.has(def.id)) {
      deleteIds.delete(def.id);
    }
  }

  // Enforce required attributes on resulting merged product state
  if (params.enforceRequired && params.categoryId) {
    const resultingPresent = new Set<string>();
    for (const existing of params.existingValues) {
      if (!deleteIds.has(existing.attributeId)) {
        resultingPresent.add(existing.attributeId);
      }
    }
    for (const u of upserts) {
      resultingPresent.add(u.attributeId);
    }

    for (const reqAttr of params.effectiveAttributes) {
      if (reqAttr.isRequired && !resultingPresent.has(reqAttr.attribute.id)) {
        issues.push({
          field: `attributeValues.${reqAttr.attribute.code}`,
          code: "REQUIRED_ATTRIBUTE_MISSING",
          message: `'${reqAttr.attribute.label}' is required for the selected jewellery category.`,
        });
      }
    }
  }

  // Build backward-compatible derived JSONB projection while preserving unknown custom keys cleanly
  const derivedLegacyJson: Record<string, unknown> = {
    ...(params.legacyAttributesBag ?? {}),
  };

  // Start from existing saved records that are NOT deleted
  const finalValueMap = new Map<string, { def: AttributeDefinitionDTO; raw: string | number | boolean | string[] | null; unit: string | null }>();
  for (const ev of params.existingValues) {
    if (deleteIds.has(ev.attributeId)) continue;
    const def = defById.get(ev.attributeId);
    if (!def) continue;
    const raw = existingRecordToRawValue(def, ev);
    finalValueMap.set(def.code, { def, raw: raw.value, unit: raw.unit });
  }
  for (const u of upserts) {
    const def = defById.get(u.attributeId);
    if (!def) continue;
    const rawVal =
      def.dataType === "boolean"
        ? u.valueBoolean
        : def.dataType === "number" || def.dataType === "measurement"
          ? u.valueNumber
          : def.dataType === "multi_select"
            ? u.valueJson
            : def.dataType === "date"
              ? (u.valueDate ? u.valueDate.toISOString().slice(0, 10) : null)
              : u.valueText;
    finalValueMap.set(def.code, { def, raw: rawVal, unit: u.valueUnit });
  }

  // Clear deleted attribute legacy keys from JSON projection
  for (const delId of deleteIds) {
    const def = defById.get(delId);
    if (!def) continue;
    delete derivedLegacyJson[def.code];
    for (const [legacyAlias, mappedCode] of Object.entries(LEGACY_KEY_TO_CODE)) {
      if (mappedCode === def.code) {
        delete derivedLegacyJson[legacyAlias];
      }
    }
  }

  // Sync canonical compatibility keys cleanly (`purity`, `metalType`, `hallmark`, `huid`, `stoneDetails`)
  for (const [code, entry] of finalValueMap.entries()) {
    const display = formatAttributeDisplayValue(entry.def, entry.raw, entry.unit);
    derivedLegacyJson[code] = entry.raw;

    if (code === "purity" && typeof entry.raw === "string") {
      derivedLegacyJson.purity = entry.raw;
    } else if (code === "metal_type") {
      derivedLegacyJson.metalType = display;
    } else if (code === "hallmark" && typeof entry.raw === "string") {
      derivedLegacyJson.hallmark = entry.raw;
    } else if (code === "huid" && typeof entry.raw === "string") {
      derivedLegacyJson.huid = entry.raw;
    }
  }

  if (
    typeof derivedLegacyJson.stoneDetails !== "string" &&
    (finalValueMap.has("stone_type") || finalValueMap.has("stone_weight"))
  ) {
    const parts: string[] = [];
    const st = finalValueMap.get("stone_type");
    const sw = finalValueMap.get("stone_weight");
    const cert = finalValueMap.get("stone_certification");
    if (st) parts.push(formatAttributeDisplayValue(st.def, st.raw, st.unit));
    if (sw) parts.push(formatAttributeDisplayValue(sw.def, sw.raw, sw.unit));
    if (cert && cert.raw !== "none") {
      parts.push(`${formatAttributeDisplayValue(cert.def, cert.raw, cert.unit)} Certified`);
    }
    if (parts.length > 0) {
      derivedLegacyJson.stoneDetails = parts.join(" · ");
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    upserts,
    deleteAttributeIds: Array.from(deleteIds),
    derivedLegacyJson,
  };
}

/**
 * Converts persisted DB rows into clean client-ready typed attributes & legacy-preserved attributes.
 */
export function serializeProductAttributeRows(params: {
  rows: Array<{
    attributeId: string;
    valueText: string | null;
    valueNumber: unknown;
    valueBoolean: boolean | null;
    valueJson: unknown;
    valueUnit: string | null;
    valueDate: Date | string | null;
    attribute: AttributeDefinitionDTO;
  }>;
  effectiveAttributes: EffectiveCategoryAttributeDTO[];
  publicOnly?: boolean;
}): {
  typedAttributes: SerializedProductAttributeValue[];
  legacyIncompatibleAttributes: SerializedProductAttributeValue[];
} {
  const effectiveMap = new Map(
    params.effectiveAttributes.map((ea, idx) => [
      ea.attribute.id,
      { isRequired: ea.isRequired, order: idx },
    ])
  );

  const typedAttributes: Array<SerializedProductAttributeValue & { _order: number }> = [];
  const legacyIncompatibleAttributes: SerializedProductAttributeValue[] = [];

  for (const row of params.rows) {
    const def = row.attribute;
    if (params.publicOnly && !def.isPublic) continue;

    let value: string | number | boolean | string[] | null = null;
    if (def.dataType === "boolean") {
      value = row.valueBoolean;
    } else if (def.dataType === "number" || def.dataType === "measurement") {
      value = row.valueNumber !== null && row.valueNumber !== undefined ? Number(row.valueNumber) : null;
    } else if (def.dataType === "multi_select") {
      value = Array.isArray(row.valueJson)
        ? row.valueJson.filter((v): v is string => typeof v === "string")
        : [];
    } else if (def.dataType === "date") {
      value =
        row.valueDate instanceof Date
          ? row.valueDate.toISOString().slice(0, 10)
          : typeof row.valueDate === "string"
            ? row.valueDate.slice(0, 10)
            : null;
    } else {
      value = row.valueText;
    }

    const eff = effectiveMap.get(def.id);
    const isCompatible = Boolean(eff) && def.isActive;
    const item: SerializedProductAttributeValue = {
      attributeId: def.id,
      code: def.code,
      label: def.label,
      attributeGroup: def.attributeGroup,
      dataType: def.dataType,
      value,
      unit: row.valueUnit,
      displayValue: formatAttributeDisplayValue(def, value, row.valueUnit),
      isRequiredInCategory: eff?.isRequired ?? false,
      isCompatibleWithCategory: isCompatible,
      isActiveDefinition: def.isActive,
      pricingOverlapKey: def.pricingOverlapKey,
    };

    if (isCompatible) {
      typedAttributes.push({ ...item, _order: eff!.order });
    } else {
      legacyIncompatibleAttributes.push(item);
    }
  }

  typedAttributes.sort((a, b) => a._order - b._order);

  return {
    typedAttributes: typedAttributes.map(({ _order: _omit, ...rest }) => rest),
    legacyIncompatibleAttributes,
  };
}

