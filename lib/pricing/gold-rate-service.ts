import "server-only";
import { db } from "@/lib/db";
import { getServerEnv } from "@/lib/env.server";
import { logger } from "@/lib/logger";
import { Prisma, type GoldRateRecord } from "@prisma/client";
import { cmpDec, divDec, parseDecimal, roundHalfUp, toFixedString, tryParseDecimal, ZERO_DEC } from "./decimal";
import { getPricingPolicy } from "./policy";
import {
  canonicalizePurityCode,
  DEFAULT_PRICING_POLICY,
  type GoldRateRecordDTO,
  type ManualGoldRateInput,
  type PreferredRateType,
  type PricingPolicyConfig,
  type RateMetalType,
  type RateType,
  type RateWeightUnit,
} from "./types";

const UNIT_GRAM_DIVISOR: Record<RateWeightUnit, string> = {
  "1g": "1",
  "10g": "10",
  "100g": "100",
  "1kg": "1000",
};

// Sanity guardrails preventing corrupt external payloads (₹/gram in INR)
const SANITY_BOUNDS_PER_GRAM: Record<RateMetalType, { min: string; max: string }> = {
  gold: { min: "500", max: "100000" },
  silver: { min: "10", max: "10000" },
  platinum: { min: "500", max: "100000" },
};

export interface NormalizedRateCandidate {
  metalType: RateMetalType;
  purityCode: string;
  currency: string;
  providerCode: string;
  sourceType: "provider" | "manual_admin";
  rateType: RateType;
  originalValue: string;
  originalUnit: RateWeightUnit;
  ratePerGram: string;
  effectiveDate: string; // YYYY-MM-DD
  marketSessionLabel?: string | null;
  fetchedAt: Date;
  isManualFallback: boolean;
  isHolidayOrWeekend: boolean;
  sourceReference?: string | null;
  notes?: string | null;
  rawPayload?: Record<string, unknown>;
}

export interface ProviderFetchResult {
  ok: boolean;
  providerCode: string;
  reasonCode?:
    | "PROVIDER_DISABLED"
    | "LICENSE_UNCONFIRMED"
    | "CREDENTIALS_MISSING"
    | "HTTP_ERROR"
    | "PARSE_ERROR"
    | "NETWORK_ERROR";
  message: string;
  rates: NormalizedRateCandidate[];
}

export interface GoldRateProviderAdapter {
  readonly providerCode: string;
  readonly displayName: string;
  readonly requiresPublicDisplayLicense: boolean;
  fetchRates(params: { policy: PricingPolicyConfig; now?: Date }): Promise<ProviderFetchResult>;
}

/**
 * Exact BigInt unit conversion to normalized ₹ per 1 gram (4 decimal places),
 * preserving original provider value and unit.
 */
export function normalizeWeightUnitRate(
  originalValue: string | number,
  originalUnit: RateWeightUnit
): { originalValueStr: string; ratePerGramStr: string } {
  const parsed = tryParseDecimal(originalValue);
  if (!parsed || cmpDec(parsed, ZERO_DEC) <= 0) {
    throw new Error(`Rate value must be a finite positive decimal. Received: ${String(originalValue)}`);
  }

  const divisor = UNIT_GRAM_DIVISOR[originalUnit];
  if (!divisor) {
    throw new Error(`Unsupported weight unit: ${String(originalUnit)}`);
  }

  const normalized = roundHalfUp(divDec(parsed, divisor, 8), 4);
  if (cmpDec(normalized, ZERO_DEC) <= 0) {
    throw new Error("Normalized per-gram rate must be strictly greater than zero.");
  }

  return {
    originalValueStr: toFixedString(parsed, 4),
    ratePerGramStr: toFixedString(normalized, 4),
  };
}

/**
 * Sanity and purity validation protecting downstream price calculations against corrupt payloads.
 */
export function validateRateSanity(params: {
  metalType: RateMetalType;
  purityCode: string;
  ratePerGramStr: string;
  effectiveDate: string;
}): { valid: boolean; reason?: string; canonicalPurity: string } {
  const canonicalPurity = canonicalizePurityCode(params.purityCode);
  if (!canonicalPurity || canonicalPurity.length < 2) {
    return { valid: false, reason: "Invalid or missing purity code.", canonicalPurity: "" };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.effectiveDate)) {
    return { valid: false, reason: "Effective date must follow YYYY-MM-DD.", canonicalPurity };
  }

  const rateDec = tryParseDecimal(params.ratePerGramStr);
  if (!rateDec || cmpDec(rateDec, ZERO_DEC) <= 0) {
    return { valid: false, reason: "Normalized per-gram rate must be positive.", canonicalPurity };
  }

  const bounds = SANITY_BOUNDS_PER_GRAM[params.metalType];
  if (cmpDec(rateDec, parseDecimal(bounds.min)) < 0 || cmpDec(rateDec, parseDecimal(bounds.max)) > 0) {
    return {
      valid: false,
      reason: `Normalized ${params.metalType} rate ₹${params.ratePerGramStr}/g falls outside safety corridor (₹${bounds.min}–₹${bounds.max}/g).`,
      canonicalPurity,
    };
  }

  return { valid: true, canonicalPurity };
}

/**
 * Returns YYYY-MM-DD and weekday index (0=Sun..6=Sat) in IST (Asia/Kolkata).
 */
export function getIstDateInfo(now: Date = new Date()): { dateStr: string; weekday: number } {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  });
  const parts = fmt.formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    dateStr: `${year}-${month}-${day}`,
    weekday: wdMap[wd] ?? 1,
  };
}

/**
 * Evaluates freshness, staleness, and weekend/holiday carry-forward rules explicitly.
 */
export function evaluateRateFreshness(params: {
  fetchedAt: Date;
  effectiveDate: Date | string;
  validationStatus: string;
  isManualFallback: boolean;
  isHolidayOrWeekendRecord: boolean;
  policy: PricingPolicyConfig;
  now?: Date;
}): {
  isStale: boolean;
  isHolidayOrWeekend: boolean;
  ageHours: number;
  freshnessLabel: string;
} {
  const now = params.now ?? new Date();
  const ageMs = Math.max(0, now.getTime() - params.fetchedAt.getTime());
  const ageHours = Math.round((ageMs / (1000 * 60 * 60)) * 10) / 10;

  const ist = getIstDateInfo(now);
  const isTodayWeekend = ist.weekday === 0 || ist.weekday === 6;
  const isTodayHoliday = params.policy.holidayDates.includes(ist.dateStr);
  const inHolidayOrWeekendWindow = params.isHolidayOrWeekendRecord || isTodayWeekend || isTodayHoliday;

  let isStale = params.validationStatus === "stale";

  if (inHolidayOrWeekendWindow && params.policy.allowWeekendHolidayCarryForward) {
    if (ageHours > params.policy.weekendHolidayMaxCarryHours) {
      isStale = true;
    }
  } else if (ageHours > params.policy.staleAfterHours) {
    isStale = true;
  }

  let freshnessLabel = params.isManualFallback ? "Admin Manual Fallback" : "Active Benchmark Rate";
  if (isStale) {
    freshnessLabel = params.isManualFallback ? "Stale Manual Fallback Rate" : "Stale Benchmark Rate";
  } else if (inHolidayOrWeekendWindow) {
    freshnessLabel = params.isManualFallback
      ? "Weekend/Holiday Fallback Carry-Forward"
      : "Holiday/Weekend Carry-Forward Rate";
  }

  return {
    isStale,
    isHolidayOrWeekend: inHolidayOrWeekendWindow,
    ageHours,
    freshnessLabel,
  };
}

export function toGoldRateDTO(
  row: GoldRateRecord,
  policy: PricingPolicyConfig = DEFAULT_PRICING_POLICY,
  now: Date = new Date()
): GoldRateRecordDTO {
  const effectiveDateStr = row.effectiveDate.toISOString().slice(0, 10);
  const freshness = evaluateRateFreshness({
    fetchedAt: row.fetchedAt,
    effectiveDate: effectiveDateStr,
    validationStatus: row.validationStatus,
    isManualFallback: row.isManualFallback,
    isHolidayOrWeekendRecord: row.isHolidayOrWeekend,
    policy,
    now,
  });

  return {
    id: row.id,
    metalType: row.metalType as RateMetalType,
    purityCode: row.purityCode,
    currency: row.currency,
    providerCode: row.providerCode,
    sourceType: row.sourceType as "provider" | "manual_admin",
    rateType: row.rateType as RateType,
    originalValue: row.originalValue.toString(),
    originalUnit: row.originalUnit as RateWeightUnit,
    ratePerGram: row.ratePerGram.toString(),
    effectiveDate: effectiveDateStr,
    marketSessionLabel: row.marketSessionLabel,
    fetchedAt: row.fetchedAt.toISOString(),
    validUntil: row.validUntil ? row.validUntil.toISOString() : null,
    isManualFallback: row.isManualFallback,
    isHolidayOrWeekend: freshness.isHolidayOrWeekend,
    validationStatus: row.validationStatus as GoldRateRecordDTO["validationStatus"],
    rejectionReason: row.rejectionReason,
    sourceReference: row.sourceReference,
    notes: row.notes,
    isStale: freshness.isStale,
    ageHours: freshness.ageHours,
    freshnessLabel: freshness.freshnessLabel,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Licensed IBJA API Adapter — STRICTLY FAIL-CLOSED BY DEFAULT.
 * Remains unactivated until paid subscription, commercial public display permission,
 * and authorized server credentials are explicitly confirmed.
 * NEVER scrapes public IBJA web pages.
 */
export class IbjaLicensedProviderAdapter implements GoldRateProviderAdapter {
  public readonly providerCode = "ibja_licensed";
  public readonly displayName = "IBJA Authorised Bullion API (Unactivated Pending Licence)";
  public readonly requiresPublicDisplayLicense = true;

  public async fetchRates(params: { policy: PricingPolicyConfig; now?: Date }): Promise<ProviderFetchResult> {
    const env = getServerEnv();
    const envEnabled = env.GOLD_RATE_PROVIDER_ENABLED === "true";
    const envLicensed = env.GOLD_RATE_PUBLIC_DISPLAY_LICENSE_CONFIRMED === "true";

    if (!params.policy.providerLicenseConfirmed || !envLicensed) {
      return {
        ok: false,
        providerCode: this.providerCode,
        reasonCode: "LICENSE_UNCONFIRMED",
        message:
          "IBJA benchmark feed is intentionally inactive until an official paid API subscription and public marketplace display licence are confirmed. Use Admin Manual Fallback Rate Entry or a licensed provider contract.",
        rates: [],
      };
    }

    if (!envEnabled || params.policy.activeProviderCode !== this.providerCode) {
      return {
        ok: false,
        providerCode: this.providerCode,
        reasonCode: "PROVIDER_DISABLED",
        message: "IBJA provider integration is currently disabled in server configuration or pricing policy.",
        rates: [],
      };
    }

    if (!env.GOLD_RATE_PROVIDER_BASE_URL || !env.GOLD_RATE_PROVIDER_API_KEY) {
      return {
        ok: false,
        providerCode: this.providerCode,
        reasonCode: "CREDENTIALS_MISSING",
        message:
          "Server-side API credentials (`GOLD_RATE_PROVIDER_BASE_URL`, `GOLD_RATE_PROVIDER_API_KEY`) are required before activating licensed IBJA sync.",
        rates: [],
      };
    }

    return fetchConfiguredJsonFeed({
      providerCode: this.providerCode,
      baseUrl: env.GOLD_RATE_PROVIDER_BASE_URL,
      apiKey: env.GOLD_RATE_PROVIDER_API_KEY,
      timeoutMs: env.GOLD_RATE_PROVIDER_TIMEOUT_MS ? parseInt(env.GOLD_RATE_PROVIDER_TIMEOUT_MS, 10) : 8000,
      now: params.now,
    });
  }
}

/**
 * Generic provider-independent HTTPS JSON bullion rate adapter for licensed API contracts.
 */
export class CustomJsonProviderAdapter implements GoldRateProviderAdapter {
  public readonly providerCode = "custom_json";
  public readonly displayName = "Licensed External JSON Bullion Provider";
  public readonly requiresPublicDisplayLicense = true;

  public async fetchRates(params: { policy: PricingPolicyConfig; now?: Date }): Promise<ProviderFetchResult> {
    const env = getServerEnv();
    if (!params.policy.providerLicenseConfirmed || env.GOLD_RATE_PUBLIC_DISPLAY_LICENSE_CONFIRMED !== "true") {
      return {
        ok: false,
        providerCode: this.providerCode,
        reasonCode: "LICENSE_UNCONFIRMED",
        message: "External bullion feed requires explicit commercial display licence confirmation before activation.",
        rates: [],
      };
    }
    if (env.GOLD_RATE_PROVIDER_ENABLED !== "true" || !env.GOLD_RATE_PROVIDER_BASE_URL || !env.GOLD_RATE_PROVIDER_API_KEY) {
      return {
        ok: false,
        providerCode: this.providerCode,
        reasonCode: "CREDENTIALS_MISSING",
        message: "External provider URL or API credentials are not configured.",
        rates: [],
      };
    }

    return fetchConfiguredJsonFeed({
      providerCode: this.providerCode,
      baseUrl: env.GOLD_RATE_PROVIDER_BASE_URL,
      apiKey: env.GOLD_RATE_PROVIDER_API_KEY,
      timeoutMs: env.GOLD_RATE_PROVIDER_TIMEOUT_MS ? parseInt(env.GOLD_RATE_PROVIDER_TIMEOUT_MS, 10) : 8000,
      now: params.now,
    });
  }
}

export async function fetchConfiguredJsonFeed(params: {
  providerCode: string;
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  now?: Date;
  fetchImpl?: typeof fetch;
}): Promise<ProviderFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 8000);
  const doFetch = params.fetchImpl ?? fetch;

  try {
    const res = await doFetch(params.baseUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${params.apiKey}`,
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        ok: false,
        providerCode: params.providerCode,
        reasonCode: "HTTP_ERROR",
        message: `Rate provider returned HTTP ${res.status}. Retaining existing valid/fallback rates safely.`,
        rates: [],
      };
    }

    const body = (await res.json()) as {
      effectiveDate?: string;
      rateType?: string;
      marketSessionLabel?: string;
      rates?: Array<{
        metalType?: string;
        purityCode?: string;
        value?: string | number;
        unit?: string;
        currency?: string;
      }>;
    };

    if (!body || !Array.isArray(body.rates)) {
      return {
        ok: false,
        providerCode: params.providerCode,
        reasonCode: "PARSE_ERROR",
        message: "Rate provider response missing valid `rates` array.",
        rates: [],
      };
    }

    const now = params.now ?? new Date();
    const defaultDate = getIstDateInfo(now).dateStr;
    const defaultRateType: RateType =
      body.rateType === "AM" || body.rateType === "PM" || body.rateType === "SPOT" ? body.rateType : "SPOT";

    const normalizedList: NormalizedRateCandidate[] = [];
    for (const item of body.rates) {
      const metalType: RateMetalType =
        item.metalType === "silver" || item.metalType === "platinum" ? item.metalType : "gold";
      const unit: RateWeightUnit =
        item.unit === "1g" || item.unit === "10g" || item.unit === "100g" || item.unit === "1kg"
          ? item.unit
          : "10g";
      const effDate =
        typeof body.effectiveDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.effectiveDate)
          ? body.effectiveDate
          : defaultDate;

      try {
        const { originalValueStr, ratePerGramStr } = normalizeWeightUnitRate(item.value ?? "", unit);
        const sanity = validateRateSanity({
          metalType,
          purityCode: item.purityCode ?? "",
          ratePerGramStr,
          effectiveDate: effDate,
        });
        if (!sanity.valid) {
          logger.warn("Skipped invalid provider rate entry", {
            providerCode: params.providerCode,
            purityCode: item.purityCode,
            reason: sanity.reason,
          });
          continue;
        }
        normalizedList.push({
          metalType,
          purityCode: sanity.canonicalPurity,
          currency: item.currency || "INR",
          providerCode: params.providerCode,
          sourceType: "provider",
          rateType: defaultRateType,
          originalValue: originalValueStr,
          originalUnit: unit,
          ratePerGram: ratePerGramStr,
          effectiveDate: effDate,
          marketSessionLabel: body.marketSessionLabel || `${params.providerCode.toUpperCase()} ${defaultRateType}`,
          fetchedAt: now,
          isManualFallback: false,
          isHolidayOrWeekend: false,
          rawPayload: { purityCode: item.purityCode, unit, originalValue: originalValueStr },
        });
      } catch {
        continue;
      }
    }

    if (normalizedList.length === 0) {
      return {
        ok: false,
        providerCode: params.providerCode,
        reasonCode: "PARSE_ERROR",
        message: "No valid bullion rate entries passed normalization & sanity checks.",
        rates: [],
      };
    }

    return {
      ok: true,
      providerCode: params.providerCode,
      message: `Successfully retrieved and normalized ${normalizedList.length} rate entries.`,
      rates: normalizedList,
    };
  } catch (err) {
    return {
      ok: false,
      providerCode: params.providerCode,
      reasonCode: "NETWORK_ERROR",
      message: `Unable to reach bullion rate provider: ${err instanceof Error ? err.message : "Network error"}. Existing active/fallback rates retained.`,
      rates: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

export function resolveRateProviderAdapter(providerCode: string): GoldRateProviderAdapter | null {
  switch (providerCode) {
    case "ibja_licensed":
      return new IbjaLicensedProviderAdapter();
    case "custom_json":
      return new CustomJsonProviderAdapter();
    default:
      return null;
  }
}

type PrismaClientLike = typeof db | Prisma.TransactionClient;

/**
 * Ingests a validated normalized rate inside a transaction, handling duplicates safely and
 * superseding older active entries cleanly when requested.
 */
export async function persistValidatedRateRecord(
  tx: PrismaClientLike,
  candidate: NormalizedRateCandidate,
  options: {
    enteredBy?: string | null;
    supersedeExistingSlot?: boolean;
  } = {}
): Promise<{ record: GoldRateRecord; duplicateSkipped: boolean }> {
  const sanity = validateRateSanity({
    metalType: candidate.metalType,
    purityCode: candidate.purityCode,
    ratePerGramStr: candidate.ratePerGram,
    effectiveDate: candidate.effectiveDate,
  });

  if (!sanity.valid) {
    throw new Error(sanity.reason || "Invalid gold rate record.");
  }

  const effDateObj = new Date(`${candidate.effectiveDate}T00:00:00.000Z`);

  // Check if active row already exists for the unique slot (provider, metal, purity, date, rateType)
  const existingActive = await tx.goldRateRecord.findFirst({
    where: {
      providerCode: candidate.providerCode,
      metalType: candidate.metalType,
      purityCode: sanity.canonicalPurity,
      effectiveDate: effDateObj,
      rateType: candidate.rateType,
      validationStatus: { in: ["valid", "stale"] },
    },
    orderBy: { fetchedAt: "desc" },
  });

  if (existingActive) {
    const sameRateValue = cmpDec(existingActive.ratePerGram.toString(), candidate.ratePerGram) === 0;
    if (sameRateValue && !options.supersedeExistingSlot) {
      return { record: existingActive, duplicateSkipped: true };
    }
    if (!options.supersedeExistingSlot) {
      throw new Error(
        `Duplicate rate slot for ${candidate.providerCode} ${sanity.canonicalPurity} (${candidate.effectiveDate} ${candidate.rateType}). Enable supersedeExistingSlot to replace.`
      );
    }

    await tx.goldRateRecord.update({
      where: { id: existingActive.id },
      data: { validationStatus: "superseded" },
    });
  }

  const created = await tx.goldRateRecord.create({
    data: {
      metalType: candidate.metalType,
      purityCode: sanity.canonicalPurity,
      currency: candidate.currency,
      providerCode: candidate.providerCode,
      sourceType: candidate.sourceType,
      rateType: candidate.rateType,
      originalValue: new Prisma.Decimal(candidate.originalValue),
      originalUnit: candidate.originalUnit,
      ratePerGram: new Prisma.Decimal(candidate.ratePerGram),
      effectiveDate: effDateObj,
      marketSessionLabel: candidate.marketSessionLabel ?? null,
      fetchedAt: candidate.fetchedAt,
      isManualFallback: candidate.isManualFallback,
      isHolidayOrWeekend: candidate.isHolidayOrWeekend,
      validationStatus: "valid",
      sourceReference: candidate.sourceReference ?? null,
      notes: candidate.notes ?? null,
      rawPayload: (candidate.rawPayload ?? {}) as Prisma.InputJsonValue,
      enteredBy: options.enteredBy ?? null,
      supersedesRateId: existingActive?.id ?? null,
    },
  });

  return { record: created, duplicateSkipped: false };
}

/**
 * Ingests an administrator-entered manual fallback rate and returns the created DTO.
 */
export async function ingestManualAdminRate(
  input: ManualGoldRateInput,
  adminUserId: string,
  client: PrismaClientLike = db
): Promise<{ rate: GoldRateRecordDTO; previousRate: GoldRateRecordDTO | null }> {
  const { originalValueStr, ratePerGramStr } = normalizeWeightUnitRate(
    input.originalValue,
    input.originalUnit
  );

  const policy = await getPricingPolicy(client);
  const canonicalPurity = canonicalizePurityCode(input.purityCode);
  if (!canonicalPurity) {
    throw new Error("Invalid purity code.");
  }

  const prevRow = await client.goldRateRecord.findFirst({
    where: {
      metalType: input.metalType,
      purityCode: canonicalPurity,
      validationStatus: { in: ["valid", "stale"] },
    },
    orderBy: [{ effectiveDate: "desc" }, { fetchedAt: "desc" }],
  });

  const { record } = await persistValidatedRateRecord(
    client,
    {
      metalType: input.metalType,
      purityCode: canonicalPurity,
      currency: policy.defaultCurrency || "INR",
      providerCode: "manual_admin_fallback",
      sourceType: "manual_admin",
      rateType: input.rateType,
      originalValue: originalValueStr,
      originalUnit: input.originalUnit,
      ratePerGram: ratePerGramStr,
      effectiveDate: input.effectiveDate,
      marketSessionLabel:
        input.marketSessionLabel?.trim() ||
        `Manual Fallback (${input.rateType})`,
      fetchedAt: new Date(),
      isManualFallback: true,
      isHolidayOrWeekend: input.isHolidayOrWeekend,
      sourceReference: input.sourceReference ?? null,
      notes: input.notes.trim(),
      rawPayload: {
        enteredVia: "admin_manual_fallback",
        originalValue: originalValueStr,
        originalUnit: input.originalUnit,
      },
    },
    {
      enteredBy: adminUserId,
      supersedeExistingSlot: input.supersedeExistingSlot,
    }
  );

  return {
    rate: toGoldRateDTO(record, policy),
    previousRate: prevRow ? toGoldRateDTO(prevRow, policy) : null,
  };
}

/**
 * Runs provider sync if licensed & enabled, persisting valid normalized records.
 * Returns structured blocker or sync summary without overwriting valid rates on failure.
 */
export async function syncWithProviderAdapter(
  adapter: GoldRateProviderAdapter,
  options: { actorUserId?: string | null; client?: PrismaClientLike } = {}
): Promise<ProviderFetchResult & { persistedIds: string[]; skippedDuplicates: number }> {
  const client = options.client ?? db;
  const policy = await getPricingPolicy(client);
  const fetchResult = await adapter.fetchRates({ policy });

  if (!fetchResult.ok || fetchResult.rates.length === 0) {
    return {
      ...fetchResult,
      persistedIds: [],
      skippedDuplicates: 0,
    };
  }

  const persistedIds: string[] = [];
  let skippedDuplicates = 0;

  for (const candidate of fetchResult.rates) {
    const res = await persistValidatedRateRecord(client, candidate, {
      enteredBy: options.actorUserId ?? null,
      supersedeExistingSlot: true,
    });
    if (res.duplicateSkipped) {
      skippedDuplicates += 1;
    } else {
      persistedIds.push(res.record.id);
    }
  }

  return {
    ...fetchResult,
    persistedIds,
    skippedDuplicates,
  };
}

/**
 * Selects the single active benchmark rate for a given `(metalType, purityCode)`
 * obeying configurable session preference (`AM` | `PM` | `SPOT` | `LATEST`)
 * and NEVER returning `invalid` or `superseded` rows.
 */
export async function getEffectiveRateForPurity(
  params: {
    metalType: RateMetalType;
    purityCode: string;
    preferredRateType?: PreferredRateType;
    policy?: PricingPolicyConfig;
  },
  client: PrismaClientLike = db
): Promise<GoldRateRecordDTO | null> {
  const canonicalPurity = canonicalizePurityCode(params.purityCode);
  if (!canonicalPurity) return null;

  const policy = params.policy ?? (await getPricingPolicy(client));
  const sessionPref =
    params.preferredRateType && params.preferredRateType !== "PLATFORM_DEFAULT"
      ? params.preferredRateType
      : policy.rateSelectionSession;

  const candidates = await client.goldRateRecord.findMany({
    where: {
      metalType: params.metalType,
      purityCode: canonicalPurity,
      validationStatus: { in: ["valid", "stale"] },
    },
    orderBy: [{ effectiveDate: "desc" }, { fetchedAt: "desc" }],
    take: 15,
  });

  if (candidates.length === 0) return null;

  // Prefer matching rateType on the most recent effective date when AM/PM/SPOT is configured
  const latestEffDate = candidates[0].effectiveDate.toISOString().slice(0, 10);
  if (sessionPref !== "LATEST") {
    const sessionMatchOnLatestDate = candidates.find(
      (c) => c.effectiveDate.toISOString().slice(0, 10) === latestEffDate && c.rateType === sessionPref
    );
    if (sessionMatchOnLatestDate) {
      return toGoldRateDTO(sessionMatchOnLatestDate, policy);
    }
  }

  return toGoldRateDTO(candidates[0], policy);
}

/**
 * Returns the latest active rate DTO per `(metalType, purityCode)` across supported purities.
 */
export async function getEffectiveBenchmarkRates(
  client: PrismaClientLike = db
): Promise<GoldRateRecordDTO[]> {
  const policy = await getPricingPolicy(client);
  const rows = await client.goldRateRecord.findMany({
    where: {
      validationStatus: { in: ["valid", "stale"] },
    },
    orderBy: [{ effectiveDate: "desc" }, { fetchedAt: "desc" }],
    take: 120,
  });

  const byKey = new Map<string, GoldRateRecord[]>();
  for (const row of rows) {
    const key = `${row.metalType}:${row.purityCode}`;
    const list = byKey.get(key) ?? [];
    list.push(row);
    byKey.set(key, list);
  }

  const results: GoldRateRecordDTO[] = [];
  for (const group of byKey.values()) {
    const latestDate = group[0].effectiveDate.toISOString().slice(0, 10);
    const chosen =
      policy.rateSelectionSession !== "LATEST"
        ? group.find(
            (r) =>
              r.effectiveDate.toISOString().slice(0, 10) === latestDate &&
              r.rateType === policy.rateSelectionSession
          ) ?? group[0]
        : group[0];

    results.push(toGoldRateDTO(chosen, policy));
  }

  return results.sort((a, b) => {
    if (a.metalType !== b.metalType) return a.metalType.localeCompare(b.metalType);
    return Number(b.purityCode) - Number(a.purityCode);
  });
}

export async function listGoldRateHistory(
  limit: number = 60,
  client: PrismaClientLike = db
): Promise<GoldRateRecordDTO[]> {
  const policy = await getPricingPolicy(client);
  const rows = await client.goldRateRecord.findMany({
    orderBy: [{ effectiveDate: "desc" }, { fetchedAt: "desc" }, { createdAt: "desc" }],
    take: Math.min(200, Math.max(1, limit)),
  });
  return rows.map((r) => toGoldRateDTO(r, policy));
}

