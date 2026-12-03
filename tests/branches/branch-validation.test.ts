import { describe, it, expect } from "vitest";
import {
  branchCreateSchema,
  branchStatusChangeSchema,
  branchUpdateSchema,
  mapZodBranchIssues,
} from "@/lib/branches/schemas";
import {
  MIN_ACTIVE_BRANCHES_FOR_ACTIVATION,
  evaluateBranchActivationEligibility,
} from "@/lib/branches/eligibility";

describe("Module 04C Unit: Branch Validation, Coordinates, Decision 06 & Eligibility", () => {
  it("accepts complete valid branch payload, normalizes phone & collection instructions, and rounds GPS coordinates", () => {
    const res = branchCreateSchema.safeParse({
      name: "  Dharampeth Flagship Counter  ",
      address: "18, West High Court Road, Near Laxmi Bhavan Square",
      locality: "Dharampeth",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440010",
      latitude: "21.14242078",
      longitude: 79.0596401234,
      contactPhone: "+91   98220   11223",
      collectionInstructions:
        "  Ground floor Bridal & Heritage Desk. Present photo ID & quotation ref at reception. ",
      isPrimary: true,
    });

    expect(res.success).toBe(true);
    if (!res.success) return;

    expect(res.data.name).toBe("Dharampeth Flagship Counter");
    expect(res.data.pincode).toBe("440010");
    expect(res.data.contactPhone).toBe("+91 98220 11223");
    expect(res.data.latitude).toBe(21.142421);
    expect(res.data.longitude).toBe(79.05964);
    expect(res.data.isPrimary).toBe(true);
    expect(res.data.collectionInstructions).toContain("Ground floor Bridal");
  });

  it("permits optional blank GPS coordinates and optional blank collectionInstructions", () => {
    const res = branchCreateSchema.safeParse({
      name: "Itwari Sarafa Desk",
      address: "Sarafa Bazaar Main Chowk, Lane 2",
      locality: "Itwari",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440002",
      latitude: "",
      longitude: null,
      contactPhone: "07122554433",
      collectionInstructions: "   ",
    });

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.latitude).toBeNull();
    expect(res.data.longitude).toBeNull();
    expect(res.data.collectionInstructions).toBeNull();
    expect(res.data.isPrimary).toBe(false);
  });

  it("rejects invalid 6-digit Indian PIN codes, short/malformed phones, and missing required address parts", () => {
    const base = {
      name: "Sadar Counter",
      address: "Kingsway Road, Near Kasturchand Park",
      locality: "Sadar",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440001",
      contactPhone: "+919822001122",
    };

    // Bad PIN codes (starts with 0, <6 digits, >6 digits, alphanumeric)
    for (const badPin of ["040001", "44001", "4400012", "44A001", ""]) {
      const parsed = branchCreateSchema.safeParse({ ...base, pincode: badPin });
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const mapped = mapZodBranchIssues(parsed.error.issues);
        expect(mapped.some((m) => m.field === "pincode")).toBe(true);
      }
    }

    // Bad phones
    for (const badPhone of ["12345", "phone-abc", ""]) {
      expect(branchCreateSchema.safeParse({ ...base, contactPhone: badPhone }).success).toBe(false);
    }

    // Missing street address / city / state
    expect(branchCreateSchema.safeParse({ ...base, address: "ab" }).success).toBe(false);
    expect(branchCreateSchema.safeParse({ ...base, city: "N" }).success).toBe(false);
    expect(branchCreateSchema.safeParse({ ...base, state: "" }).success).toBe(false);
  });

  it("rejects out-of-range GPS coordinates and unpaired latitude/longitude", () => {
    const base = {
      name: "Sitabuldi Desk",
      address: "Main Road, Variety Square",
      locality: "Sitabuldi",
      city: "Nagpur",
      state: "Maharashtra",
      pincode: "440012",
      contactPhone: "+919822112233",
    };

    for (const badLat of [-90.0001, 90.0001, "91", "abc", Number.NaN]) {
      expect(
        branchCreateSchema.safeParse({ ...base, latitude: badLat, longitude: 79.08 }).success
      ).toBe(false);
    }

    for (const badLon of [-180.0001, 180.0001, "-185", "xyz", Number.POSITIVE_INFINITY]) {
      expect(
        branchCreateSchema.safeParse({ ...base, latitude: 21.14, longitude: badLon }).success
      ).toBe(false);
    }

    // Unpaired latitude without longitude
    const missingLon = branchCreateSchema.safeParse({ ...base, latitude: 21.14 });
    expect(missingLon.success).toBe(false);
    if (!missingLon.success) {
      expect(missingLon.error.issues.some((i) => i.path.includes("longitude"))).toBe(true);
    }

    // Unpaired longitude without latitude
    const missingLat = branchCreateSchema.safeParse({ ...base, longitude: 79.08 });
    expect(missingLat.success).toBe(false);
    if (!missingLat.success) {
      expect(missingLat.error.issues.some((i) => i.path.includes("latitude"))).toBe(true);
    }
  });

  it("enforces strict tenant/lifecycle & Open Decision 06 boundaries on payloads", () => {
    const forbiddenSmuggling = [
      { name: "Main", shopId: "11111111-1111-4111-8111-111111111111" },
      { name: "Main", id: "11111111-1111-4111-8111-111111111111" },
      { name: "Main", status: "inactive" },
      { name: "Main", verificationStatus: "verified" },
      { name: "Main", sellingStatus: "active" },
      // Decision 06 non-goals rejected strictly
      { name: "Main", appointmentSlots: ["10:00-11:00"] },
      { name: "Main", capacityLimit: 5 },
      { name: "Main", pickupOtpRequired: true },
      { name: "Main", autoAssignOrders: true },
    ];

    for (const payload of forbiddenSmuggling) {
      expect(branchUpdateSchema.safeParse(payload).success).toBe(false);
    }

    expect(
      branchStatusChangeSchema.safeParse({ isActive: false, reason: "Seasonal renovation" }).success
    ).toBe(true);
    expect(
      branchStatusChangeSchema.safeParse({ isActive: "false" }).success
    ).toBe(false);
  });

  it("evaluates showroom activation eligibility cleanly (`>= 1` active branch)", () => {
    expect(MIN_ACTIVE_BRANCHES_FOR_ACTIVATION).toBe(1);

    const zero = evaluateBranchActivationEligibility([]);
    expect(zero.eligible).toBe(false);
    expect(zero.activeBranchCount).toBe(0);
    expect(zero.reason).toBeTruthy();

    const onlyInactive = evaluateBranchActivationEligibility([
      { status: "inactive", isPrimary: false },
    ]);
    expect(onlyInactive.eligible).toBe(false);
    expect(onlyInactive.activeBranchCount).toBe(0);
    expect(onlyInactive.inactiveBranchCount).toBe(1);

    const oneActive = evaluateBranchActivationEligibility([
      { status: "active", isPrimary: true },
      { status: "inactive", isPrimary: false },
    ]);
    expect(oneActive.eligible).toBe(true);
    expect(oneActive.activeBranchCount).toBe(1);
    expect(oneActive.inactiveBranchCount).toBe(1);
    expect(oneActive.hasPrimaryActiveBranch).toBe(true);
    expect(oneActive.reason).toBeNull();
  });
});

