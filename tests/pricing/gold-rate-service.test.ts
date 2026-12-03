import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

import {
  CustomJsonProviderAdapter,
  evaluateRateFreshness,
  fetchConfiguredJsonFeed,
  IbjaLicensedProviderAdapter,
  normalizeWeightUnitRate,
  resolveRateProviderAdapter,
  validateRateSanity,
} from "@/lib/pricing/gold-rate-service";
import { DEFAULT_PRICING_POLICY, type PricingPolicyConfig } from "@/lib/pricing/types";

describe("Gold Rate Normalization, Validation & Freshness Rules", () => {
  it("converts 1g, 10g, 100g, and 1kg quotes cleanly to exact per-gram INR", () => {
    expect(normalizeWeightUnitRate("76543", "10g")).toEqual({
      originalValueStr: "76543.0000",
      ratePerGramStr: "7654.3000",
    });
    expect(normalizeWeightUnitRate("765430", "100g")).toEqual({
      originalValueStr: "765430.0000",
      ratePerGramStr: "7654.3000",
    });
    expect(normalizeWeightUnitRate("92500", "1kg")).toEqual({
      originalValueStr: "92500.0000",
      ratePerGramStr: "92.5000",
    });
    expect(normalizeWeightUnitRate("7654.55", "1g")).toEqual({
      originalValueStr: "7654.5500",
      ratePerGramStr: "7654.5500",
    });

    expect(() => normalizeWeightUnitRate("0", "10g")).toThrow();
    expect(() => normalizeWeightUnitRate("-500", "10g")).toThrow();
    expect(() => normalizeWeightUnitRate("invalid", "10g")).toThrow();
  });

  it("rejects out-of-corridor corrupt gold/silver/platinum rates and invalid purities", () => {
    expect(
      validateRateSanity({
        metalType: "gold",
        purityCode: "22K",
        ratePerGramStr: "7250.0000",
        effectiveDate: "2026-11-09",
      })
    ).toEqual({ valid: true, canonicalPurity: "916" });

    const tooLowGold = validateRateSanity({
      metalType: "gold",
      purityCode: "999",
      ratePerGramStr: "50.0000",
      effectiveDate: "2026-11-09",
    });
    expect(tooLowGold.valid).toBe(false);
    expect(tooLowGold.reason).toMatch(/safety corridor/);

    const absurdHighGold = validateRateSanity({
      metalType: "gold",
      purityCode: "999",
      ratePerGramStr: "250000.0000",
      effectiveDate: "2026-11-09",
    });
    expect(absurdHighGold.valid).toBe(false);

    const badDate = validateRateSanity({
      metalType: "silver",
      purityCode: "999",
      ratePerGramStr: "92.0000",
      effectiveDate: "09-11-2026",
    });
    expect(badDate.valid).toBe(false);
  });

  it("flags stale weekday rates and applies explicit holiday/weekend carry-forward rules", () => {
    const mondayMorning = new Date("2026-11-09T09:00:00+05:30");
    const mondayFreshFetch = new Date("2026-11-09T08:00:00+05:30");
    const staleFridayFetch = new Date("2026-11-05T12:00:00+05:30");

    const freshEval = evaluateRateFreshness({
      fetchedAt: mondayFreshFetch,
      effectiveDate: "2026-11-09",
      validationStatus: "valid",
      isManualFallback: true,
      isHolidayOrWeekendRecord: false,
      policy: DEFAULT_PRICING_POLICY,
      now: mondayMorning,
    });
    expect(freshEval.isStale).toBe(false);
    expect(freshEval.freshnessLabel).toBe("Admin Manual Fallback");

    const staleEval = evaluateRateFreshness({
      fetchedAt: staleFridayFetch,
      effectiveDate: "2026-11-05",
      validationStatus: "valid",
      isManualFallback: true,
      isHolidayOrWeekendRecord: false,
      policy: DEFAULT_PRICING_POLICY,
      now: mondayMorning,
    });
    expect(staleEval.isStale).toBe(true);
    expect(staleEval.freshnessLabel).toBe("Stale Manual Fallback Rate");

    // Sunday IST carry-forward from Friday afternoon (~40h age < 84h carry window)
    const sundayAfternoon = new Date("2026-11-08T15:00:00+05:30");
    const fridayCloseFetch = new Date("2026-11-06T18:30:00+05:30");
    const weekendEval = evaluateRateFreshness({
      fetchedAt: fridayCloseFetch,
      effectiveDate: "2026-11-06",
      validationStatus: "valid",
      isManualFallback: false,
      isHolidayOrWeekendRecord: false,
      policy: DEFAULT_PRICING_POLICY,
      now: sundayAfternoon,
    });
    expect(weekendEval.isHolidayOrWeekend).toBe(true);
    expect(weekendEval.isStale).toBe(false);
    expect(weekendEval.freshnessLabel).toBe("Holiday/Weekend Carry-Forward Rate");

    // Configured weekday market holiday carries forward safely
    const diwaliPolicy: PricingPolicyConfig = {
      ...DEFAULT_PRICING_POLICY,
      holidayDates: ["2026-11-09"],
      staleAfterHours: 12,
      weekendHolidayMaxCarryHours: 84,
    };
    const holidayEval = evaluateRateFreshness({
      fetchedAt: new Date("2026-11-07T18:00:00+05:30"),
      effectiveDate: "2026-11-07",
      validationStatus: "valid",
      isManualFallback: true,
      isHolidayOrWeekendRecord: false,
      policy: diwaliPolicy,
      now: mondayMorning, // 39h old > 12h weekday threshold, but < 84h holiday window
    });
    expect(holidayEval.isHolidayOrWeekend).toBe(true);
    expect(holidayEval.isStale).toBe(false);
  });
});

describe("Provider-Independent Licensed Adapter Layer (Fail-Closed Defaults)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("GOLD_RATE_PROVIDER_ENABLED", "false");
    vi.stubEnv("GOLD_RATE_PUBLIC_DISPLAY_LICENSE_CONFIRMED", "false");
    vi.stubEnv("GOLD_RATE_PROVIDER_BASE_URL", "");
    vi.stubEnv("GOLD_RATE_PROVIDER_API_KEY", "");
    delete process.env.GOLD_RATE_PROVIDER_ENABLED;
    delete process.env.GOLD_RATE_PUBLIC_DISPLAY_LICENSE_CONFIRMED;
    delete process.env.GOLD_RATE_PROVIDER_BASE_URL;
    delete process.env.GOLD_RATE_PROVIDER_API_KEY;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("keeps IBJA & Custom JSON adapters fail-closed unless commercial licence, enablement, and credentials exist", async () => {
    expect(resolveRateProviderAdapter("ibja_licensed")).toBeInstanceOf(IbjaLicensedProviderAdapter);
    expect(resolveRateProviderAdapter("custom_json")).toBeInstanceOf(CustomJsonProviderAdapter);
    expect(resolveRateProviderAdapter("none")).toBeNull();

    const ibja = new IbjaLicensedProviderAdapter();

    // 1. Licence unconfirmed -> LICENSE_UNCONFIRMED
    const resNoLicense = await ibja.fetchRates({ policy: DEFAULT_PRICING_POLICY });
    expect(resNoLicense.ok).toBe(false);
    expect(resNoLicense.reasonCode).toBe("LICENSE_UNCONFIRMED");

    // 2. Policy & env licence confirmed, but provider disabled -> PROVIDER_DISABLED
    process.env.GOLD_RATE_PUBLIC_DISPLAY_LICENSE_CONFIRMED = "true";
    const licensedPolicy: PricingPolicyConfig = {
      ...DEFAULT_PRICING_POLICY,
      activeProviderCode: "ibja_licensed",
      providerLicenseConfirmed: true,
    };
    const resDisabled = await ibja.fetchRates({ policy: licensedPolicy });
    expect(resDisabled.ok).toBe(false);
    expect(resDisabled.reasonCode).toBe("PROVIDER_DISABLED");

    // 3. Enabled & licensed, missing credentials -> CREDENTIALS_MISSING
    process.env.GOLD_RATE_PROVIDER_ENABLED = "true";
    const resNoCreds = await ibja.fetchRates({ policy: licensedPolicy });
    expect(resNoCreds.ok).toBe(false);
    expect(resNoCreds.reasonCode).toBe("CREDENTIALS_MISSING");
  });

  it("handles mocked licensed JSON feeds, HTTP errors, corrupt payloads, and out-of-bounds items cleanly", async () => {
    // HTTP 503 failure
    const httpErrRes = await fetchConfiguredJsonFeed({
      providerCode: "ibja_licensed",
      baseUrl: "https://api.example-bullion.test/v1/rates",
      apiKey: "dummy-server-key",
      fetchImpl: (async () =>
        new Response("Service Unavailable", { status: 503 })) as typeof fetch,
    });
    expect(httpErrRes.ok).toBe(false);
    expect(httpErrRes.reasonCode).toBe("HTTP_ERROR");

    // Corrupt response missing `rates` array
    const parseErrRes = await fetchConfiguredJsonFeed({
      providerCode: "custom_json",
      baseUrl: "https://api.example-bullion.test/v1/rates",
      apiKey: "dummy-server-key",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ status: "ok", unexpected: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch,
    });
    expect(parseErrRes.ok).toBe(false);
    expect(parseErrRes.reasonCode).toBe("PARSE_ERROR");

    // Network exception
    const netErrRes = await fetchConfiguredJsonFeed({
      providerCode: "ibja_licensed",
      baseUrl: "https://api.example-bullion.test/v1/rates",
      apiKey: "dummy-server-key",
      fetchImpl: (async () => {
        throw new Error("ECONNREFUSED");
      }) as typeof fetch,
    });
    expect(netErrRes.ok).toBe(false);
    expect(netErrRes.reasonCode).toBe("NETWORK_ERROR");

    // Valid normalized payload with one corrupt out-of-bounds rate item filtered out
    const okRes = await fetchConfiguredJsonFeed({
      providerCode: "ibja_licensed",
      baseUrl: "https://api.example-bullion.test/v1/rates",
      apiKey: "dummy-server-key",
      now: new Date("2026-11-09T07:00:00Z"),
      fetchImpl: (async (_url, init) => {
        const headers = init?.headers as Record<string, string>;
        expect(headers.Authorization).toBe("Bearer dummy-server-key");
        return new Response(
          JSON.stringify({
            effectiveDate: "2026-11-09",
            rateType: "AM",
            marketSessionLabel: "IBJA Opening AM",
            rates: [
              { metalType: "gold", purityCode: "999", value: "78500", unit: "10g", currency: "INR" },
              { metalType: "gold", purityCode: "916", value: "71900", unit: "10g", currency: "INR" },
              { metalType: "silver", purityCode: "999", value: "93500", unit: "1kg", currency: "INR" },
              { metalType: "gold", purityCode: "750", value: "5", unit: "10g", currency: "INR" }, // corrupt sanity fail
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch,
    });

    expect(okRes.ok).toBe(true);
    expect(okRes.rates).toHaveLength(3);
    expect(okRes.rates[0].ratePerGram).toBe("7850.0000");
    expect(okRes.rates[1].ratePerGram).toBe("7190.0000");
    expect(okRes.rates[2].ratePerGram).toBe("93.5000");
    expect(okRes.rates[0].isManualFallback).toBe(false);
  });
});
